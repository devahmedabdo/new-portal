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
import { Alert, Option, SaControl, Select, Selection, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { WasteTypesApi } from '../data-access/manufacturing.api';
import {
  WasteTypeEnums,
  WasteTypePayload,
  WasteTypeRow,
} from '../data-access/manufacturing.models';

interface WasteModalData {
  value: string;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Create or edit a waste type.
 *
 * ## Recoverable and its item are one decision, so they sit together
 *
 * A recoverable type says the material goes back into the process, and the item
 * says what it goes back in AS. Recoverable with no item means the material
 * leaves the ledger at the moment it is recovered — the server refuses it, and
 * this form shows the requirement the instant the switch is on rather than at
 * save time.
 *
 * A disposal cost on a recoverable type is not an error and is not hidden: broke
 * can be both re-pulped and, past a point, skipped.
 */
@Component({
  selector: 'app-waste-type-form-modal',
  templateUrl: './waste-type-form-modal.html',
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
    provideFormStore<WasteTypeRow | null, WasteTypeRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          category: fb.control('other'),
          isRecoverable: fb.control(false),
          itemId: fb.control<ObjectId | null>(null),
          disposalCostPerUnit: fb.control<number | null>(null),
          description: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<WasteModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(WasteTypesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              category: row.category,
              isRecoverable: row.isRecoverable,
              itemId: row.itemId ?? null,
              disposalCostPerUnit: row.disposalCostPerUnit ?? null,
              description: row.description ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              category: 'other',
              isRecoverable: false,
              itemId: null,
              disposalCostPerUnit: null,
              description: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(WasteTypesApi);

        const body: WasteTypePayload = {
          name: v.name,
          category: v.category,
          isRecoverable: Boolean(v.isRecoverable),
          // Only where it means something. An item left behind on a type that
          // was switched to disposed would send a recovery target for material
          // nothing recovers.
          itemId: v.isRecoverable ? v.itemId || undefined : undefined,
          disposalCostPerUnit: num(v.disposalCostPerUnit),
          description: String(v.description ?? '').trim(),
          isActive: Boolean(v.isActive),
        };

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.wasteTypes.saved',
      embedded: true,
    }),
  ],
})
export class WasteTypeFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<WasteTypeRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<WasteModalData>(DIALOG_DATA).value === 'new';

  private readonly api = inject(WasteTypesApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<WasteTypeEnums>({ categories: [] });

  private readonly formTick = signal(0);

  protected readonly isRecoverable = computed(() => {
    this.formTick();
    return Boolean(this.form.get('isRecoverable')?.value);
  });

  /** Recoverable with nothing to recover it into — refused server-side. */
  protected readonly itemMissing = computed(() => {
    this.formTick();
    return this.isRecoverable() && !this.form.get('itemId')?.value;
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
