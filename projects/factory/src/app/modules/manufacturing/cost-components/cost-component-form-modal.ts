import { DIALOG_DATA } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { CostComponentsApi } from '../data-access/manufacturing.api';
import {
  CostBasis,
  CostComponentEnums,
  CostComponentPayload,
  CostComponentRow,
  rateIsRequired,
} from '../data-access/manufacturing.models';

interface ComponentModalData {
  value: string;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Create or edit a cost component.
 *
 * ## The basis decides whether a rate exists at all
 *
 * An `actual` component's figure comes from the ledger, so the rate field is not
 * shown: a rate there would be a second answer to a question the books already
 * answer, and the two would disagree the first month somebody edited one.
 *
 * Every other basis **requires** a rate, and the form says so before save — a
 * rated component with no rate contributes nothing to a planned cost, and its
 * share of the variance lands on whichever component did have one. That is a
 * wrong number that looks like a right one.
 */
@Component({
  selector: 'app-cost-component-form-modal',
  templateUrl: './cost-component-form-modal.html',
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
    Alert,
    StatusChanger,
  ],
  providers: [
    provideFormStore<CostComponentRow | null, CostComponentRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          componentType: fb.control('overhead'),
          basis: fb.control<CostBasis>('per_output_unit'),
          rate: fb.control<number | null>(null),
          rateUnit: fb.control(''),
          productionLineId: fb.control<ObjectId | null>(null),
          description: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<ComponentModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(CostComponentsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              componentType: row.componentType,
              basis: row.basis,
              rate: row.rate ?? null,
              rateUnit: row.rateUnit ?? '',
              productionLineId: row.productionLineId ?? null,
              description: row.description ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              componentType: 'overhead',
              basis: 'per_output_unit' as CostBasis,
              rate: null,
              rateUnit: '',
              productionLineId: null,
              description: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(CostComponentsApi);
        const basis = v.basis as CostBasis;

        const body: CostComponentPayload = {
          name: v.name,
          componentType: v.componentType,
          basis,
          // Never on an `actual` component — the ledger answers for it, and a
          // stored rate would be a second answer that drifts.
          rate: rateIsRequired(basis) ? num(v.rate) : null,
          rateUnit: rateIsRequired(basis)
            ? String(v.rateUnit ?? '').trim() || undefined
            : undefined,
          productionLineId: v.productionLineId || undefined,
          description: String(v.description ?? '').trim(),
          isActive: Boolean(v.isActive),
        };

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.costComponents.saved',
      embedded: true,
    }),
  ],
})
export class CostComponentFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    CostComponentRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ComponentModalData>(DIALOG_DATA).value === 'new';

  private readonly api = inject(CostComponentsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<CostComponentEnums>({ types: [], bases: [] });

  private readonly formTick = signal(0);

  protected readonly basis = computed<CostBasis>(() => {
    this.formTick();
    return (this.form.get('basis')?.value ?? 'per_output_unit') as CostBasis;
  });

  /** Every basis but `actual` needs a rate. */
  protected readonly needsRate = computed(() => rateIsRequired(this.basis()));

  protected readonly rateMissing = computed(() => {
    this.formTick();
    return this.needsRate() && num(this.form.get('rate')?.value) === null;
  });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.formTick.update((n) => n + 1));
  }
}
