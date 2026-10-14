import { DIALOG_DATA } from '@angular/cdk/dialog';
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
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of, tap } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Option, SaControl, Select, Selection, StatusChanger, TooltipDirective } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { ProductionStagesApi } from '../data-access/manufacturing.api';
import {
  isValidMeasurementKey,
  MeasurementType,
  ProductionStagePayload,
  ProductionStageRow,
  StageEnums,
  stageDoesSomething,
} from '../data-access/manufacturing.models';

interface StageModalData {
  value: string;
}

/** Carries the measurements array and the loaded row between the two factories. */
interface StageHolder {
  array: FormArray<FormGroup> | null;
  row: ProductionStageRow | null;
}

const STAGE_HOLDER = new InjectionToken<StageHolder>('production-stage-holder');

function measurementGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    key: fb.control('', Validators.required),
    name: fb.group({
      ar: fb.control('', Validators.required),
      en: fb.control('', Validators.required),
    }),
    unit: fb.control(''),
    dataType: fb.control<MeasurementType>('number'),
    required: fb.control(false),
    min: fb.control<number | null>(null),
    max: fb.control<number | null>(null),
    /** Comma-separated in the form; split on submit. A chip editor is phase 4's problem. */
    options: fb.control(''),
    hint: fb.control(''),
  });
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The stage editor — where the factory's process is actually configured.
 *
 * ## The measurement rows ARE the feature
 *
 * Everything else on this form is a label. The rows below declare what the stage
 * records, and phase 4 renders exactly those inputs on a production run. Adding
 * a reading here is what "configurable stages" means in practice.
 *
 * ## An existing key is locked, and the form says why
 *
 * The server refuses renaming or removing a key once the stage has any, because
 * every reading on every past run is stored under it and a missing map key reads
 * as "not measured" rather than as an error. So the key input is **read-only on
 * a row that was loaded**, and the delete button is hidden on it — inviting an
 * edit the server will reject is worse than not offering it.
 *
 * New rows added in this session are freely editable and freely removable: they
 * have no readings behind them yet.
 *
 * ## The per-type fields appear only where they mean something
 *
 * A `select` shows its options and hides min/max; a `number` does the reverse.
 * Showing all of them always is how a `min` ends up on a text reading, which the
 * server ignores and the next reader misreads as a rule.
 */
@Component({
  selector: 'app-production-stage-form-modal',
  templateUrl: './production-stage-form-modal.html',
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
    Btn,
    Badge,
    Alert,
    TooltipDirective,
    StatusChanger,
  ],
  providers: [
    {
      provide: STAGE_HOLDER,
      useFactory: (): StageHolder => ({ array: null, row: null }),
    },
    provideFormStore<ProductionStageRow | null, ProductionStageRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          sequence: fb.control<number | null>(null),
          consumesInput: fb.control(true),
          producesOutput: fb.control(true),
          producesWaste: fb.control(false),
          isQualityCheckpoint: fb.control(false),
          productionLineId: fb.control<ObjectId | null>(null),
          defaultWarehouseId: fb.control<ObjectId | null>(null),
          description: fb.control(''),
          isActive: fb.control(true),
          measurements: fb.array([] as FormGroup[]),
        });

        inject(STAGE_HOLDER).array = group.get(
          'measurements',
        ) as FormArray<FormGroup>;
        return group;
      },
      load: () => {
        const { value } = inject<StageModalData>(DIALOG_DATA);
        if (value === 'new') return of(null);

        const fb = inject(NonNullableFormBuilder);
        const holder = inject(STAGE_HOLDER);

        return inject(ProductionStagesApi)
          .get(value)
          .pipe(
            tap((row) => {
              holder.row = row;
              const array = holder.array;
              if (!array) return;
              // Grown before the patch — `FormArray.patchValue` drops values past
              // the current length, so a stage with four readings patched into an
              // empty array would keep none.
              const wanted = row.measurements?.length ?? 0;
              while (array.length < wanted) array.push(measurementGroup(fb));
              while (array.length > wanted) array.removeAt(array.length - 1);
            }),
          );
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              sequence: row.sequence,
              consumesInput: row.consumesInput,
              producesOutput: row.producesOutput,
              producesWaste: row.producesWaste,
              isQualityCheckpoint: row.isQualityCheckpoint,
              productionLineId: row.productionLineId ?? null,
              defaultWarehouseId: row.defaultWarehouseId ?? null,
              description: row.description ?? '',
              isActive: row.isActive,
              measurements: (row.measurements ?? []).map((m) => ({
                key: m.key,
                name: m.name,
                unit: m.unit ?? '',
                dataType: m.dataType,
                required: m.required,
                min: m.min ?? null,
                max: m.max ?? null,
                options: (m.options ?? []).join(', '),
                hint: m.hint ?? '',
              })),
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              sequence: null,
              consumesInput: true,
              producesOutput: true,
              producesWaste: false,
              isQualityCheckpoint: false,
              productionLineId: null,
              defaultWarehouseId: null,
              description: '',
              isActive: true,
              measurements: [],
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(ProductionStagesApi);

        const body: ProductionStagePayload = {
          name: v.name,
          sequence: num(v.sequence),
          consumesInput: Boolean(v.consumesInput),
          producesOutput: Boolean(v.producesOutput),
          producesWaste: Boolean(v.producesWaste),
          isQualityCheckpoint: Boolean(v.isQualityCheckpoint),
          productionLineId: v.productionLineId || undefined,
          defaultWarehouseId: v.defaultWarehouseId || undefined,
          description: String(v.description ?? '').trim(),
          isActive: Boolean(v.isActive),
          measurements: (v.measurements ?? [])
            .filter((m: any) => String(m.key ?? '').trim())
            .map((m: any) => ({
              key: String(m.key).trim(),
              name: m.name,
              unit: String(m.unit ?? '').trim() || undefined,
              dataType: m.dataType,
              required: Boolean(m.required),
              // Only where the type uses them — a min on a text reading is a
              // rule the server ignores and the next reader misinterprets.
              min: m.dataType === 'number' ? num(m.min) : null,
              max: m.dataType === 'number' ? num(m.max) : null,
              options:
                m.dataType === 'select'
                  ? String(m.options ?? '')
                      .split(',')
                      .map((o: string) => o.trim())
                      .filter(Boolean)
                  : [],
              hint: String(m.hint ?? '').trim() || undefined,
            })),
        };

        const code = String(v.code ?? '').trim().toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.productionStages.saved',
      embedded: true,
    }),
  ],
})
export class ProductionStageFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    ProductionStageRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<StageModalData>(DIALOG_DATA).value === 'new';

  private readonly holder = inject(STAGE_HOLDER);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(ProductionStagesApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<StageEnums>({ measurementTypes: [] });
  protected readonly loaded = signal<ProductionStageRow | null>(null);

  /** How many rows were LOADED — everything past this index is new this session. */
  private readonly lockedCount = signal(0);

  private readonly formTick = signal(0);

  protected get measurements(): FormArray<FormGroup> {
    return this.form.get('measurements') as FormArray<FormGroup>;
  }

  /**
   * A stage must do something — the server refuses one that neither consumes,
   * produces nor wastes, because it renders an empty panel and posts nothing.
   */
  protected readonly doesNothing = computed(() => {
    this.formTick();
    return !stageDoesSomething({
      consumesInput: Boolean(this.form.get('consumesInput')?.value),
      producesOutput: Boolean(this.form.get('producesOutput')?.value),
      producesWaste: Boolean(this.form.get('producesWaste')?.value),
    });
  });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.formTick.update((n) => n + 1));

    effect(() => {
      this.store.status();
      const row = this.holder.row;
      if (row && this.loaded() !== row) {
        this.loaded.set(row);
        this.lockedCount.set(row.measurements?.length ?? 0);
      }
    });
  }

  /**
   * A row that came back from the server, and whose key is therefore locked.
   *
   * The readings on every past run are stored under it. Rows added in this
   * session sit past this index and are free.
   */
  protected isLocked(index: number): boolean {
    return index < this.lockedCount();
  }

  protected typeOf(index: number): MeasurementType {
    this.formTick();
    return this.measurements.at(index).get('dataType')!.value as MeasurementType;
  }

  /** The key is user-typed and becomes a Mongo map key — validated as the server does. */
  protected keyIsInvalid(index: number): boolean {
    this.formTick();
    const key = String(this.measurements.at(index).get('key')!.value ?? '').trim();
    return Boolean(key) && !isValidMeasurementKey(key);
  }

  /** Two rows claiming one key would overwrite each other on every run. */
  protected keyIsDuplicate(index: number): boolean {
    this.formTick();
    const key = String(this.measurements.at(index).get('key')!.value ?? '').trim();
    if (!key) return false;
    return (
      this.measurements.controls.filter(
        (row) => String(row.get('key')!.value ?? '').trim() === key,
      ).length > 1
    );
  }

  /** A select with no options is refused by the server. */
  protected optionsMissing(index: number): boolean {
    this.formTick();
    if (this.typeOf(index) !== 'select') return false;
    return !String(this.measurements.at(index).get('options')!.value ?? '').trim();
  }

  protected addMeasurement(): void {
    this.measurements.push(measurementGroup(this.fb));
  }

  /** Only a row added this session — a loaded one has readings behind it. */
  protected removeMeasurement(index: number): void {
    if (this.isLocked(index)) return;
    this.measurements.removeAt(index);
  }
}
