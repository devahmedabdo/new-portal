import { DIALOG_DATA } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select, Selection, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { QualityParametersApi } from '../data-access/manufacturing.api';
import {
  QualityParameterEnums,
  QualityParameterPayload,
  QualityParameterRow,
  TOLERANCE_FIELDS,
  ToleranceMode,
  toleranceLabel,
} from '../data-access/manufacturing.models';

interface ParameterModalData {
  value: string;
}

/** Every bound any mode can use — the set `syncBoundValidators` reconciles. */
const ALL_BOUND_FIELDS = ['target', 'tolerance', 'minValue', 'maxValue'] as const;

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Create or edit a quality parameter.
 *
 * ## The mode decides which bounds exist, and the form follows it
 *
 * `symmetric` is target ± tolerance; `range` is two ends; `minimum` and
 * `maximum` are one. Showing all four fields always is how a parameter ends up
 * with a `maxValue` its mode ignores — a number somebody will later read as a
 * limit that is not being applied.
 *
 * The fields the mode uses are **required**, and the form says so before save:
 * a parameter with a mode and no bounds is a test that can never fail, and a
 * check that always passes is worse than no check because somebody relies on it.
 *
 * ## The preview line is the point of the form
 *
 * `500 ± 10 gsm` is what the lab will read on a test sheet. Showing it live is
 * how a mis-keyed tolerance is caught here rather than on a failed reel.
 */
@Component({
  selector: 'app-quality-parameter-form-modal',
  templateUrl: './quality-parameter-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Selection,
    Alert,
    StatusChanger,
  ],
  providers: [
    provideFormStore<QualityParameterRow | null, QualityParameterRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          unit: fb.control(''),
          toleranceMode: fb.control<ToleranceMode>('range'),
          target: fb.control<number | null>(null),
          tolerance: fb.control<number | null>(null),
          minValue: fb.control<number | null>(null),
          maxValue: fb.control<number | null>(null),
          precision: fb.control<number | null>(2),
          isRequired: fb.control(false),
          sequence: fb.control<number | null>(null),
          description: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<ParameterModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(QualityParametersApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              unit: row.unit ?? '',
              toleranceMode: row.toleranceMode,
              target: row.target ?? null,
              tolerance: row.tolerance ?? null,
              minValue: row.minValue ?? null,
              maxValue: row.maxValue ?? null,
              precision: row.precision,
              isRequired: row.isRequired,
              sequence: row.sequence,
              description: row.description ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              unit: '',
              toleranceMode: 'range' as ToleranceMode,
              target: null,
              tolerance: null,
              minValue: null,
              maxValue: null,
              precision: 2,
              isRequired: false,
              sequence: null,
              description: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(QualityParametersApi);
        const mode = v.toleranceMode as ToleranceMode;
        const uses = (field: string) => TOLERANCE_FIELDS[mode].includes(field);

        const body: QualityParameterPayload = {
          name: v.name,
          unit: String(v.unit ?? '').trim() || undefined,
          toleranceMode: mode,
          // Only the bounds the mode uses. A leftover `maxValue` on a `minimum`
          // parameter is a number somebody will read as a limit that is not
          // being applied.
          target: uses('target') ? num(v.target) : null,
          tolerance: uses('tolerance') ? num(v.tolerance) : null,
          minValue: uses('minValue') ? num(v.minValue) : null,
          maxValue: uses('maxValue') ? num(v.maxValue) : null,
          precision: num(v.precision),
          isRequired: Boolean(v.isRequired),
          sequence: num(v.sequence),
          description: String(v.description ?? '').trim(),
          isActive: Boolean(v.isActive),
        };

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.qualityParameters.saved',
      embedded: true,
    }),
  ],
})
export class QualityParameterFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    QualityParameterRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ParameterModalData>(DIALOG_DATA).value === 'new';

  private readonly api = inject(QualityParametersApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<QualityParameterEnums>({ toleranceModes: [] });

  private readonly formTick = signal(0);

  protected readonly mode = computed<ToleranceMode>(() => {
    this.formTick();
    return (this.form.get('toleranceMode')?.value ?? 'range') as ToleranceMode;
  });

  /** What the lab will read on a test sheet — live, so a mis-key is caught here. */
  protected readonly preview = computed(() => {
    this.formTick();
    const v = this.form.getRawValue() as any;
    return toleranceLabel({
      toleranceMode: this.mode(),
      target: num(v.target),
      tolerance: num(v.tolerance),
      minValue: num(v.minValue),
      maxValue: num(v.maxValue),
      unit: String(v.unit ?? '').trim() || null,
    });
  });

  /** A mode with its bounds unfilled is a test that can never fail. */
  protected readonly boundsMissing = computed(() => {
    this.formTick();
    const v = this.form.getRawValue() as any;
    return TOLERANCE_FIELDS[this.mode()].some((field) => num(v[field]) === null);
  });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.formTick.update((n) => n + 1));

    // The mode decides which bounds are required — see `syncBoundValidators`.
    this.form
      .get('toleranceMode')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncBoundValidators());

    // And again once an existing parameter has loaded, because `toForm` writes
    // the mode without going through the subscription above.
    effect(() => {
      if (this.store.status() !== 'loaded') return;
      this.syncBoundValidators();
    });

    this.syncBoundValidators();
  }

  /**
   * Required-ness follows the mode, on the CONTROL and not just the label.
   *
   * `[required]="true"` in the template does two things, and the second is easy
   * to miss: besides the asterisk, it matches Angular's own `RequiredValidator`
   * (`:not([type=checkbox])[required][formControlName]`), which puts a real
   * `Validators.required` on the control.
   *
   * The form opens on `range`, which renders `minValue` AND `maxValue`. Choose
   * `minimum` and `maxValue` is hidden — while still carrying that validator and
   * still being empty. The result is a form that is invalid for ever, with
   * nothing on screen to fix, because the offending field is not rendered. That
   * was the bug.
   *
   * So the component owns this rather than leaving it to whichever directives
   * happen to be alive: the bounds the mode uses are required, the ones it does
   * not are cleared — validator AND value, since `submit` nulls them anyway and
   * a leftover number makes the preview describe a limit that will not be saved.
   */
  private syncBoundValidators(): void {
    const mode = (this.form.get('toleranceMode')?.value ?? 'range') as ToleranceMode;
    const used = TOLERANCE_FIELDS[mode] ?? [];

    for (const field of ALL_BOUND_FIELDS) {
      const ctrl = this.form.get(field);
      if (!ctrl) continue;

      if (used.includes(field)) {
        ctrl.setValidators(Validators.required);
      } else {
        ctrl.clearValidators();
        if (ctrl.value !== null) ctrl.setValue(null, { emitEvent: false });
      }
      ctrl.updateValueAndValidity({ emitEvent: false });
    }
  }
  /** Whether the current mode uses this bound — decides if the field renders. */
  protected uses(field: string): boolean {
    return TOLERANCE_FIELDS[this.mode()].includes(field);
  }
}
