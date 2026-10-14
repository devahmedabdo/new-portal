import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormArray,
  FormGroup,
  FormsModule,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ConfirmService } from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Column,
  Datepicker,
  Kpi,
  Loading,
  Option,
  SaControl,
  Select,
  Selection,
  Table,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import { switchMap, tap } from 'rxjs';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { ViewField } from '../../../shared/view-field/view-field';
import { ProductSpecsApi } from '../data-access/sales.api';
import {
  boundLabel,
  canVersionSpec,
  missingBounds,
  ProductSpecEnums,
  ProductSpecPayload,
  ProductSpecRow,
  requiredBoundsFor,
  specIsEditable,
  specTone,
  ToleranceMode,
} from '../data-access/sales.models';

/**
 * Carries the lines `FormArray` and the loaded row out of the two factories.
 *
 * `FormArray.patchValue` silently drops values past the array's length, so it
 * has to be GROWN before the patch — and `FormStore` exposes the form, not the
 * record behind it, which this screen needs for the version, the window and the
 * lifecycle.
 */
interface SpecHolder {
  array: FormArray<FormGroup> | null;
  row: ProductSpecRow | null;
}

const SPEC_HOLDER = new InjectionToken<SpecHolder>('product-spec-details-holder');

function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    qualityParameterId: fb.control<ObjectId | null>(null, Validators.required),
    toleranceMode: fb.control<ToleranceMode>('symmetric', Validators.required),
    target: fb.control<number | null>(null),
    tolerance: fb.control<number | null>(null),
    minValue: fb.control<number | null>(null),
    maxValue: fb.control<number | null>(null),
    unit: fb.control(''),
    isCritical: fb.control(false),
    notes: fb.control(''),
  });
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * One customer specification, whole (`/sales/product-specs/:id`).
 *
 * ## Why this is a page and not the dialog it replaced
 *
 * A specification is negotiated, not filled in. The customer and the product are
 * known when it is opened; the tolerances arrive one instrument at a time as the
 * lab agrees each, the physical limits when somebody checks the customer's
 * mandrel, the packing note when the shipping clerk reads the contract. The old
 * dialog asked for all of it at once, which asks somebody to invent the parts
 * they do not have — and an invented tolerance is worse than an absent one,
 * because the line will be trusted.
 *
 * ## The bounds a mode needs are the only ones shown
 *
 * `symmetric` takes a target and a spread; `range` takes two ends; `minimum` and
 * `maximum` take one each. A tolerance whose bounds are unfilled is a test that
 * can never fail — the server refuses it, and this page says which FIELD is
 * missing rather than which request failed.
 *
 * The mode is **not** inherited from the quality parameter: a customer routinely
 * tightens a range into a maximum ("we do not care how dry it is, only that it
 * is under 8"), and inheriting it would make that unsayable.
 *
 * ## An active specification is a RECORD, not a disabled form
 *
 * It is a document two companies signed, and the server refuses the PATCH. The
 * change is a **new version**, which copies it into a fresh draft and leaves the
 * running one exactly as it was for everything already shipped against it.
 *
 * ## Activation is here because the DATES are
 *
 * Open-ended is a succession: it closes the running version the day before and
 * archives it. A bounded window is an insertion, and the server refuses it on
 * overlap rather than truncating a period somebody set deliberately. A one-click
 * button cannot express the second, which is why the window is typed here.
 */
@Component({
  selector: 'app-product-spec-details-page',
  templateUrl: './product-spec-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    ReactiveFormsModule,
    TranslocoDirective,
    LocalizedPipe,
    HasPermDirective,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Selection,
    Datepicker,
    Card,
    Kpi,
    Table,
    Column,
    Badge,
    Btn,
    Alert,
    Loading,
    TooltipDirective,
    ViewField,
  ],
  providers: [
    {
      provide: SPEC_HOLDER,
      useFactory: (): SpecHolder => ({ array: null, row: null }),
    },
    provideFormStore<ProductSpecRow, ProductSpecRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          widths: fb.control(''),
          coreDiameter: fb.control<number | null>(null),
          maxRollDiameter: fb.control<number | null>(null),
          maxRollWeight: fb.control<number | null>(null),
          packing: fb.control(''),
          marking: fb.control(''),
          customerReference: fb.control(''),
          notes: fb.control(''),
          lines: fb.array([] as FormGroup[]),
        });

        inject(SPEC_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      /* `paramMap`, not `snapshot` — the router reuses the component, and
         creating a new version navigates from one specification to another. */
      load: () => {
        const fb = inject(NonNullableFormBuilder);
        const holder = inject(SPEC_HOLDER);
        const api = inject(ProductSpecsApi);

        return inject(ActivatedRoute).paramMap.pipe(
          switchMap((params) => api.get(params.get('id') as ObjectId)),
          tap((row) => {
            holder.row = row;
            const array = holder.array;
            if (!array) return;
            const wanted = row.lines?.length ?? 0;
            while (array.length < wanted) array.push(lineGroup(fb));
            while (array.length > wanted) array.removeAt(array.length - 1);
          }),
        );
      },
      toForm: (row) => ({
        widths: (row.widths ?? []).join(', '),
        coreDiameter: row.coreDiameter ?? null,
        maxRollDiameter: row.maxRollDiameter ?? null,
        maxRollWeight: row.maxRollWeight ?? null,
        packing: row.packing ?? '',
        marking: row.marking ?? '',
        customerReference: row.customerReference ?? '',
        notes: row.notes ?? '',
        lines: (row.lines ?? []).map((line) => ({
          qualityParameterId: line.qualityParameterId,
          toleranceMode: line.toleranceMode,
          target: line.target ?? null,
          tolerance: line.tolerance ?? null,
          minValue: line.minValue ?? null,
          maxValue: line.maxValue ?? null,
          unit: line.unit ?? '',
          isCritical: Boolean(line.isCritical),
          notes: line.notes ?? '',
        })),
      }),
      submit: (value) => {
        const v = value as Record<string, any>;
        const holder = inject(SPEC_HOLDER);

        const widths = String(v['widths'] ?? '')
          .split(/[,\s]+/)
          .map((piece: string) => Number(piece))
          .filter((width: number) => Number.isFinite(width) && width > 0);

        // `Partial`: the customer and the item identify the version series and
        // the server refuses a change to either, so an update never carries
        // them — which is exactly what `ErpResource.update` accepts.
        const body: Partial<ProductSpecPayload> = {
          widths,
          coreDiameter: num(v['coreDiameter']),
          maxRollDiameter: num(v['maxRollDiameter']),
          maxRollWeight: num(v['maxRollWeight']),
          packing: String(v['packing'] ?? '').trim(),
          marking: String(v['marking'] ?? '').trim(),
          customerReference: String(v['customerReference'] ?? '').trim(),
          notes: String(v['notes'] ?? '').trim(),
          lines: (v['lines'] ?? [])
            // A row added and left blank is dropped rather than reported as a
            // validation error the user did not ask for.
            .filter((line: any) => line.qualityParameterId)
            .map((line: any) => ({
              qualityParameterId: line.qualityParameterId,
              toleranceMode: line.toleranceMode,
              // Only the bounds the mode uses: sending a stale `target` on a
              // `range` line would store a number nothing reads and print a
              // spec sheet that contradicts itself.
              ...(requiredBoundsFor(line.toleranceMode).includes('target')
                ? { target: num(line.target) }
                : {}),
              ...(requiredBoundsFor(line.toleranceMode).includes('tolerance')
                ? { tolerance: num(line.tolerance) }
                : {}),
              ...(requiredBoundsFor(line.toleranceMode).includes('minValue')
                ? { minValue: num(line.minValue) }
                : {}),
              ...(requiredBoundsFor(line.toleranceMode).includes('maxValue')
                ? { maxValue: num(line.maxValue) }
                : {}),
              unit: String(line.unit ?? '').trim() || undefined,
              isCritical: Boolean(line.isCritical),
              notes: String(line.notes ?? '').trim() || undefined,
            })),
        };

        return inject(ProductSpecsApi).update(holder.row!._id, body);
      },
      successToastKey: 'factory.productSpecs.saved',
      embedded: true,
    }),
  ],
})
export class ProductSpecDetailsPage {
  protected readonly PERM = PERM;
  protected readonly tone = specTone;
  protected readonly bounds = boundLabel;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    ProductSpecRow,
    ProductSpecRow
  >;
  protected readonly form = this.store.form;

  private readonly holder = inject(SPEC_HOLDER);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(ProductSpecsApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly row = signal<ProductSpecRow | null>(null);
  protected readonly busy = signal(false);
  protected readonly enums = signal<ProductSpecEnums>({
    statuses: [],
    toleranceModes: [],
  });

  /** The bounded-window activation, which a one-click button cannot express. */
  protected readonly effectiveFrom = signal('');
  protected readonly effectiveTo = signal('');

  protected readonly loading = computed(() => this.store.status() === 'loading');

  /**
   * A `FormArray` is not a signal, so everything derived from the lines reads
   * this tick — a `computed` over `lines.controls` evaluates once and never
   * again, and every bound hint below would freeze at its first value.
   */
  private readonly formTick = signal(0);

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }

  /** An active or archived specification is superseded, never edited. */
  protected readonly readOnly = computed(() => {
    const row = this.row();
    return !row || !specIsEditable(row);
  });

  protected readonly canActivate = computed(
    () => this.row()?.specStatus === 'draft',
  );

  protected readonly canVersion = computed(() => {
    const row = this.row();
    return !!row && canVersionSpec(row);
  });

  /** Every line whose mode has an unfilled bound — refused server-side. */
  protected readonly incomplete = computed(() => {
    this.formTick();
    return this.lines.controls.filter(
      (line) => missingBounds(line.value as any).length > 0,
    ).length;
  });

  protected readonly criticalCount = computed(() => {
    this.formTick();
    return this.lines.controls.filter((line) => line.get('isCritical')?.value)
      .length;
  });

  protected readonly lineCount = computed(() => {
    this.formTick();
    return this.lines.length;
  });

  /** The agreed tolerances as the record shows them, for the read-only view. */
  protected readonly documentLines = computed(() => this.row()?.lines ?? []);

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.formTick.update((n) => n + 1));

    effect(() => {
      if (this.store.status() !== 'loaded') return;

      const row = this.holder.row;
      if (!row || row === this.row()) return;

      this.row.set(row);
      // Seeded here too: the load patches the form without a user touching it,
      // and a tick fed only by `valueChanges` would leave every derived hint
      // reading its initial value until somebody typed.
      this.formTick.update((n) => n + 1);
      if (!specIsEditable(row)) this.form.disable({ emitEvent: false });
      else this.form.enable({ emitEvent: false });
    });
  }

  // ── the lines ─────────────────────────────────────────────────────────────

  /** Which fields this line's mode actually uses. */
  protected uses(index: number, field: string): boolean {
    this.formTick();
    const mode = this.lines.at(index)?.get('toleranceMode')
      ?.value as ToleranceMode;
    return requiredBoundsFor(mode).includes(field);
  }

  /** The fields this line's mode needs and has not got. */
  protected missing(index: number): string[] {
    this.formTick();
    return missingBounds(this.lines.at(index)?.value as any);
  }

  /** `120 ± 5` — what the spec sheet will print for this line. */
  protected preview(index: number): string {
    this.formTick();
    return boundLabel(this.lines.at(index)?.value as any);
  }

  protected addLine(): void {
    if (!this.readOnly()) this.lines.push(lineGroup(this.fb));
  }

  protected removeLine(index: number): void {
    if (!this.readOnly()) this.lines.removeAt(index);
  }

  // ── the lifecycle ─────────────────────────────────────────────────────────

  /**
   * Puts it into force over a stated window.
   *
   * Open-ended (no `effectiveTo`) is a succession that closes the running
   * version; a bounded one is an insertion, refused on overlap rather than
   * truncating a period somebody set deliberately.
   */
  protected activate(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    this.busy.set(true);
    void this.confirm
      .ask({
        titleKey: 'factory.productSpecs.activateTitle',
        messageKey: 'factory.productSpecs.activateMessage',
        color: 'success',
        action: () =>
          this.api
            .activate(row._id, {
              effectiveFrom: this.effectiveFrom() || undefined,
              effectiveTo: this.effectiveTo() || undefined,
            })
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        this.busy.set(false);
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          type: 'success',
          message: this.transloco.translate('factory.productSpecs.activated'),
        });
        // Reload rather than patch: activating stamps the window and switches
        // the whole page to the record view.
        this.store.reload();
      });
  }

  /**
   * Copies it into a new draft.
   *
   * The supported way to change a specification in force: the running version
   * stays exactly as it was for everything already shipped against it.
   */
  protected newVersion(): void {
    const row = this.row();
    if (!row) return;

    this.api
      .newVersion(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((created) => {
        this.toaster.show({
          icon: 'copy',
          type: 'success',
          message: this.transloco.translate('factory.productSpecs.versioned'),
        });
        // Straight into the new draft: nobody makes a version to look at it.
        void this.router.navigate(['/sales/product-specs', created._id]);
      });
  }

  protected remove(): void {
    const row = this.row();
    if (!row) return;

    void this.confirm
      .ask({
        titleKey: 'factory.productSpecs.deleteTitle',
        messageKey: 'factory.productSpecs.deleteMessage',
        color: 'error',
        action: () =>
          this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          type: 'error',
          message: this.transloco.translate('factory.productSpecs.deleted'),
        });
        void this.router.navigate(['/sales/product-specs']);
      });
  }
}
