import {
  DestroyRef,
  InjectionToken,
  Injector,
  Provider,
  Signal,
  computed,
  inject,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormArray, FormGroup } from '@angular/forms';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, Subject } from 'rxjs';

import {
  FIELD_DISPLAY_KEYS,
  FieldDisplay,
  FieldDisplayRegistry,
} from './field-display';
import { applyServerErrors } from './server-errors';
import { FormPluginItem, FormMountFn } from './form-plugin';
import {
  ApiError,
  ApiValidationError,
} from '@space-core-http';
import { ToastService } from '@space-ui/ui';
import { FormSaveBar } from '../form-save-bar';
// ----- types ----------------------------------------------------------------

/**
 * `idle`    — built, nothing loaded yet (create forms with no `load`).
 * `loading` — the edit row is being fetched.
 * `loaded`  — ready to edit (baseline captured).
 * `saving`  — a submit is in flight.
 * `error`   — the load failed (the form is unusable).
 */
export type FormStatus = 'idle' | 'loading' | 'loaded' | 'saving' | 'error';

/**
 * One human-readable entry in the change-stack: which field changed, and its
 * before/after DISPLAY strings (resolved through the field-display registry —
 * labels, not ids). Rendered in the save bar and the leave-confirm count.
 */
export interface FormChange {
  /** Dotted control path (e.g. `cat_id`). */
  path: string;
  /** Translated field label (e.g. `Category`). */
  label: string;
  /** Display of the baseline value (e.g. `Beverages`). */
  fromDisplay: string;
  /** Display of the current value (e.g. `Coffee`). */
  toDisplay: string;
}

/** Context handed to `load` — runs in the page injection context. */
export interface FormLoadContext {
  /** Route param convenience (the page can also just `inject(ActivatedRoute)`). */
  readonly injector: Injector;
}

// ----- DI -------------------------------------------------------------------

/** DI handle for the page's FormStore — the save bar and form-fields self-serve from it. */
export const FormStoreProvider = new InjectionToken<
  FormStore<unknown, unknown>
>('FormStoreProvider');

/** Everything one form declares: its group, data source, submit and display hooks. */
export interface ProvideFormStoreConfig<T, R> {
  /** Build the reactive form — runs in the page injection context. */
  form: () => FormGroup;
  /** Optional edit-row fetch — runs in the page injection context per call. */
  load?: (ctx: FormLoadContext) => Observable<T>;
  /** Map a loaded row onto the form value (e.g. snake_case row → form shape). */
  toForm?: (row: T) => Record<string, unknown>;
  /**
   * Persist the form. Runs in the PAGE injection context, so `inject()` works
   * directly inside it. Receives the (optionally `toPayload`-mapped) value and
   * the store (for e.g. revalidating a sibling list).
   */
  submit: (value: unknown, store: FormStore<T, R>) => Observable<R>;
  /** Map the form value to the request body (e.g. drop UI-only fields). */
  toPayload?: (value: Record<string, unknown>) => unknown;
  /** Transloco key for the success toast (omit = no toast). */
  successToastKey?: string;
  /**
   * Embedded forms render the save bar in a modal footer instead of the page
   * toolbar, so the toolbar contribution is skipped. The same `FormSaveBar`
   * stays usable via `[mode]="'embedded'"` inside `[modalFooter]`.
   */
  embedded?: boolean;
  /**
   * Extra controls to MERGE into the page toolbar alongside the save bar —
   * the form's "plugins" (a Post/Approve button, a status chip, a print
   * action…). Each is a self-serving component contributed via the SAME
   * provider pattern as the save bar (`provideToolbarItem`); they
   * `inject(FormStoreProvider)` + page services for their state. Ignored when
   * `embedded` (a modal has no page toolbar — put actions in the footer).
   * Page-owned one-off buttons can instead be projected straight into
   * `<app-toolbar>…</app-toolbar>`; this is for reusable, DI-driven controls.
   */
  toolbar?: readonly FormPluginItem[];
  /**
   * Optional: how to mount the save bar/plugins into the host app's chrome.
   * Omit if you have no toolbar system — render `<app-form-save-bar
   * mode="embedded">` by hand instead.
   */
  mount?: FormMountFn;
}

/**
 * Declare a page's WHOLE form in one place — the form analogue of
 * `provideDataTable`. Provides the `FormStore` under `FormStoreProvider` and
 * (unless `embedded`) contributes the floating save bar to the page toolbar.
 * The form-fields and save bar self-serve from the store instead of being
 * hand-wired:
 *
 *   @Component({
 *     providers: provideFormStore<CategoryRow, CategoryRow>({
 *       form: () => inject(NonNullableFormBuilder).group({
 *         name: ['', Validators.required],
 *         cat_id: [null],
 *       }),
 *       load: () => inject(CategoriesApi).get(inject(ActivatedRoute).snapshot.params['id']),
 *       toForm: (row) => ({ name: row.name, cat_id: row.category_id }),
 *       submit: (value, store) => inject(CategoriesApi).save(value),
 *       successToastKey: 'form.saved',
 *     }),
 *   })
 *   export class CategoryForm {
 *     protected readonly store = inject(FormStoreProvider) as FormStore<CategoryRow, CategoryRow>;
 *   }
 *
 * `form`, `load` and `submit` run in the page injection context, so `inject()`
 * works directly inside them.
 */
export function provideFormStore<T, R>(
  config: ProvideFormStoreConfig<T, R>,
): Provider[] {
  return [
    {
      provide: FormStoreProvider,
      useFactory: () => {
        const injector = inject(Injector);
        return new FormStore<T, R>(injector, {
          ...config,
          // Re-enter the page context per call so `inject()` works inside hooks.
          form: () => runInInjectionContext(injector, () => config.form()),
          load: config.load
            ? (ctx) => runInInjectionContext(injector, () => config.load!(ctx))
            : undefined,
          submit: (value, store) =>
            runInInjectionContext(injector, () => config.submit(value, store)),
        });
      },
    },
    // The save bar lives in the page toolbar — UNLESS the form is embedded in a
    // modal, where the same component renders in the footer instead. The
    // change-stack popover rides inside the save bar, so it lands in the
    // toolbar with it. Form "plugins" merge into the same toolbar.
    ...(config.embedded || !config.mount
      ? []
      : [
          ...config.mount(FormSaveBar, 100),
          ...(config.toolbar ?? []).map((item) =>
            config.mount!(
              item.component,
              item.order ?? 0,
              item.slot ?? 'start',
            ),
          ),
        ]),
  ];
}

// ----- store ----------------------------------------------------------------

/**
 * Form state container: one per form page/modal. Owns the reactive group, the
 * load/submit lifecycle and the human-readable CHANGE-STACK (form value diffed
 * against the last saved baseline, mapped through the field-display registry).
 *
 * Must be instantiated in an injection context (the `provideFormStore`
 * factory does this) — it reads `TranslocoService`, `DestroyRef`, etc.
 */
export class FormStore<T, R> {
  private readonly transloco = inject(TranslocoService);
  private readonly toaster = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  /** Per-field label + value-formatter registry (filled by the form-fields). */
  readonly displays = new FieldDisplayRegistry();

  readonly form: FormGroup;

  readonly status = signal<FormStatus>('idle');
  readonly saving = signal(false);
  /** Form-level (non-field) server error — e.g. a 500 or an unmatched 422 key. */
  readonly serverError = signal<string | null>(null);

  /**
   * Live form value. The form's `valueChanges` is mirrored into a signal so
   * the change-stack (and `dirty`) recompute reactively as the user types.
   */
  private readonly value = signal<Record<string, unknown>>({});
  /** The saved baseline the change-stack diffs against (set on load/markSaved). */
  private readonly baseline = signal<Record<string, unknown>>({});

  /** Emits `R` after every successful save (page can react — toast, navigate). */
  private readonly savedSubject = new Subject<R>();
  readonly saved$ = this.savedSubject.asObservable();

  constructor(
    private readonly injector: Injector,
    private readonly config: ProvideFormStoreConfig<T, R>,
  ) {
    this.form = config.form();

    // Mirror form value into a signal so `changes`/`dirty` are reactive.
    this.value.set(this.snapshot());
    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.value.set(this.snapshot()));

    if (config.load) {
      this.load();
    } else {
      // Create form — the empty form IS the baseline.
      this.baseline.set(this.snapshot());
      this.status.set('idle');
    }
  }

  // ----- change-stack -------------------------------------------------------

  /**
   * The CHANGE-STACK: every field whose current value differs from the saved
   * baseline, as a human-readable `{ label, fromDisplay, toDisplay }`. Drives
   * the save bar, the undo, and the leave-confirm count. Recomputes from the
   * value/baseline signals — no manual bookkeeping.
   */
  readonly changes: Signal<FormChange[]> = computed(() => {
    const flatBase = flatten(this.baseline());
    const flatCurrent = flatten(this.value());
    const paths = new Set([...flatBase.keys(), ...flatCurrent.keys()]);

    const out: FormChange[] = [];
    for (const path of paths) {
      const from = flatBase.get(path);
      const to = flatCurrent.get(path);
      if (sameValue(from, to)) continue;
      out.push({
        path,
        label: this.displays.label(path),
        fromDisplay: this.display(path, from),
        toDisplay: this.display(path, to),
      });
    }
    return out;
  });

  /** Dirty = there is at least one change on the stack. */
  readonly dirty = computed(() => this.changes().length > 0);

  /** Number of pending changes — the leave-confirm and save-bar count. */
  readonly changeCount = computed(() => this.changes().length);

  // ----- field display registration -----------------------------------------

  /** A form-field registers its control's display here on init. */
  registerDisplay(display: FieldDisplay): void {
    this.displays.register(display);
  }

  unregisterDisplay(path: string): void {
    this.displays.unregister(path);
  }

  // ----- lifecycle ----------------------------------------------------------

  /**
   * Re-run the edit-row fetch — backs the error-state retry in `form[appForm]`.
   * A no-op for create forms (no `load` configured).
   */
  reload(): void {
    this.load();
  }

  private load(): void {
    if (!this.config.load) return;
    this.status.set('loading');
    this.serverError.set(null);
    this.config
      .load({ injector: this.injector })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          const value = this.config.toForm
            ? this.config.toForm(row)
            : (row as Record<string, unknown>);
          this.form.patchValue(value);
          this.form.markAsPristine();
          this.value.set(this.snapshot());
          this.markSaved();
          this.status.set('loaded');
        },
        error: (error: unknown) => {
          this.status.set('error');
          this.serverError.set(
            error instanceof ApiError ? error.message : null,
          );
        },
      });
  }

  /**
   * Persist the form. Validates first; on a server 422 maps field errors onto
   * the controls (each gets a `server` error the form-field shows as a danger
   * border) and unmatched/non-field errors onto `serverError`. On success
   * clears the baseline (the saved value becomes the new clean state), shows
   * the optional toast and emits `saved$`.
   */
  save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.snapshot();
    const payload = this.config.toPayload
      ? this.config.toPayload(value)
      : value;

    this.saving.set(true);
    this.status.set('saving');
    this.serverError.set(null);
    this.clearServerErrors();

    this.config
      .submit(payload, this)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.saving.set(false);
          this.status.set('loaded');
          this.markSaved();
          const toastKey = this.config.successToastKey;
          if (toastKey) {
            this.toaster.show({
              message: this.transloco.translate(toastKey),
              // `check` is not in the sprite — it rendered as a blank glyph on
              // every form save. `circle-check` is what every other success
              // toast in both apps uses.
              icon: 'circle-check',
              type: 'success',
              // chipClass: 'bg-success-light text-success-text',
            });
          }
          this.savedSubject.next(result);
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.status.set('loaded');
          if (error instanceof ApiValidationError) {
            applyServerErrors(this.form, error);
          } else if (error instanceof ApiError) {
            this.serverError.set(error.message);
          } else {
            this.serverError.set(null);
          }
        },
      });
  }

  /**
   * Undo: pop the LAST change off the stack and revert just that control to
   * its baseline value. The change-stack recomputes, dropping the entry.
   */
  undo(): void {
    const stack = this.changes();
    const last = stack[stack.length - 1];
    if (!last) return;
    const control = this.form.get(last.path.split('.'));
    if (!control) return;
    const baseValue = flatten(this.baseline()).get(last.path);
    control.setValue(baseValue ?? null);
    control.setErrors(stripServerError(control.errors));
    this.value.set(this.snapshot());
  }

  /**
   * Revert a SINGLE field (by its change-stack path) back to its baseline
   * value — powers the per-entry revert in the change-stack popover. The
   * entry drops off the stack as the value/baseline reconverge.
   */
  revertChange(path: string): void {
    const control = this.form.get(path.split('.'));
    if (!control) return;
    const baseValue = flatten(this.baseline()).get(path);
    control.setValue(baseValue ?? null);
    control.setErrors(stripServerError(control.errors));
    this.value.set(this.snapshot());
  }

  /** Revert the WHOLE form back to the saved baseline (discard all changes). */
  reset(): void {
    this.form.reset(this.baseline());
    this.clearServerErrors();
    this.serverError.set(null);
    this.value.set(this.snapshot());
  }

  /**
   * Promote the current value to the baseline — the form becomes "clean"
   * (the change-stack empties) without a reload. Called after a successful
   * save and after a load.
   */
  markSaved(): void {
    this.baseline.set(this.snapshot());
    this.form.markAsPristine();
    this.value.set(this.snapshot());
  }

  // ----- internals ----------------------------------------------------------

  private snapshot(): Record<string, unknown> {
    return structuredClone(this.form.getRawValue());
  }

  /** Resolve a value at a path through the field registry, translating tokens. */
  private display(path: string, value: unknown): string {
    const raw = this.displays.format(path, value);
    if (raw === FIELD_DISPLAY_KEYS.yes)
      return this.transloco.translate(FIELD_DISPLAY_KEYS.yes);
    if (raw === FIELD_DISPLAY_KEYS.no)
      return this.transloco.translate(FIELD_DISPLAY_KEYS.no);
    return raw;
  }

  // ----- server-error housekeeping ------------------------------------------

  /** Strip the per-control `server` error from every control (new save attempt). */
  private clearServerErrors(): void {
    const visit = (control: AbstractControl): void => {
      if (control instanceof FormGroup) {
        for (const child of Object.values(control.controls)) visit(child);
      } else if (control instanceof FormArray) {
        for (const child of control.controls) visit(child);
      } else {
        control.setErrors(stripServerError(control.errors));
      }
    };
    for (const child of Object.values(this.form.controls)) visit(child);
    if (this.form.errors?.['server']) {
      this.form.setErrors(stripServerError(this.form.errors));
    }
  }
}

// ----- value diffing helpers ------------------------------------------------

/**
 * Flatten a (possibly nested) form value into dotted paths → leaf values, so
 * `lines.0.qty` and `cat_id` are diffed uniformly. Arrays index by position.
 */
function flatten(value: Record<string, unknown>): Map<string, unknown> {
  const out = new Map<string, unknown>();
  const walk = (node: unknown, prefix: string): void => {
    if (Array.isArray(node)) {
      // An array of PRIMITIVES (e.g. `tags`, role `permissions`) is ONE field —
      // diff it as a whole so a 30-key permission set is a single change-stack
      // entry, not 30 indexed ones. Arrays of OBJECTS (line items) still walk by
      // index so each line/field diffs on its own.
      if (
        node.length === 0 ||
        node.every((item) => item === null || typeof item !== 'object')
      ) {
        out.set(prefix, node);
        return;
      }
      node.forEach((item, i) =>
        walk(item, prefix ? `${prefix}.${i}` : String(i)),
      );
      return;
    }
    if (node && typeof node === 'object' && !isLeafObject(node)) {
      for (const [key, child] of Object.entries(node)) {
        walk(child, prefix ? `${prefix}.${key}` : key);
      }
      return;
    }
    out.set(prefix, node);
  };
  for (const [key, child] of Object.entries(value)) walk(child, key);
  return out;
}

/**
 * `{ ar, en }` localized payloads and `Date`s are LEAVES — their display is
 * resolved by a registered `formatValue`, not diffed field by field.
 */
function isLeafObject(node: object): boolean {
  return node instanceof Date || 'ar' in node || 'en' in node;
}

/** Loose equality for form leaves — handles null/undefined and primitives. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (a instanceof Date && b instanceof Date)
    return a.getTime() === b.getTime();
  if (typeof a === 'object' && typeof b === 'object') {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return false;
}

/** Remove only the `server` key from a control's error bag, keeping client errors. */
function stripServerError(
  errors: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!errors || !('server' in errors)) return errors;
  const rest = { ...errors };
  delete rest['server'];
  return Object.keys(rest).length ? rest : null;
}
