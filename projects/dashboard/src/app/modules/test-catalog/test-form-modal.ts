import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormArray,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalService, ModalShell } from '@space-ui/modal';
import { Alert, Btn, Icon, Option, SaControl, Select, Tab, Tabs } from '@space-ui/ui';

import { LangService, localize } from '@space-core-translate';

import {
  REFERENCE_GENDERS,
  SAMPLE_TYPES,
  VALUE_TYPES,
  ValueType,
} from '../../core/models/lis.enums';
import { ObjectId } from '../../core/models/lis.models';
import {
  ParameterReferencesData,
  ParameterReferencesModal,
} from '../reference-profiles/parameter-references-modal';
import { TestDefinitionsApi } from './data-access/test-catalog.api';
import {
  TestDefinitionPayload,
  TestDefinitionRow,
  categoryId,
} from './data-access/test-catalog.models';

interface TestModalData {
  value: string;
}

/**
 * Create / edit a test definition and its parameters (API guide section 5.3).
 *
 * On CREATE the parameters ride along in the body — the endpoint accepts them
 * inline. On EDIT they are separate resources addressed by their own id
 * (`/test-definitions/parameters/:parameterId`), so the parameters tab writes
 * them individually and the main save only touches the definition.
 *
 * Reference ranges are the point of this screen: they are what the backend
 * matches against a patient's gender and age to flag every result, and what
 * decides whether a value raises a critical alert.
 */
@Component({
  selector: 'app-test-form-modal',
  templateUrl: './test-form-modal.html',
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
    Btn,
    Icon,
    Alert,
    Tabs,
    Tab,
  ],
  providers: [
    provideFormStore<TestDefinitionRow | null, TestDefinitionRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          category: fb.control<ObjectId | null>(null, Validators.required),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          // Optional: omitted, the backend generates `TD-00001`. A code the
          // lab types (`CBC`) is kept verbatim and does not disturb the sequence.
          code: fb.control(''),
          sampleType: fb.control<string>('blood', Validators.required),
          sampleVolume: fb.control<number | null>(null),
          turnaroundTime: fb.control<number>(24),
          method: fb.group({
            ar: fb.control(''),
            en: fb.control(''),
          }),
          defaultPrice: fb.control<number>(0),
          parameters: fb.array<FormGroup>([]),
        });
      },
      load: () => {
        const { value } = inject<TestModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(TestDefinitionsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              category: categoryId(row),
              name: row.name,
              code: row.code,
              sampleType: row.sampleType,
              sampleVolume: row.sampleVolume ?? null,
              turnaroundTime: row.turnaroundTime ?? 24,
              method: row.method ?? { ar: '', en: '' },
              defaultPrice: row.defaultPrice ?? 0,
            }
          : {
              id: null,
              category: null,
              name: { ar: '', en: '' },
              code: '',
              sampleType: 'blood',
              sampleVolume: null,
              turnaroundTime: 24,
              method: { ar: '', en: '' },
              defaultPrice: 0,
            },
      submit: (value) => {
        const v = value as {
          id: ObjectId | null;
          category: ObjectId;
          name: TestDefinitionPayload['name'];
          code: string;
          sampleType: TestDefinitionPayload['sampleType'];
          sampleVolume: number | null;
          turnaroundTime: number;
          method: { ar: string; en: string };
          defaultPrice: number;
          parameters?: TestDefinitionPayload['parameters'];
        };
        const api = inject(TestDefinitionsApi);
        const body: TestDefinitionPayload = {
          category: v.category,
          name: v.name,
          ...(v.code ? { code: v.code } : {}),
          sampleType: v.sampleType,
          sampleVolume: v.sampleVolume ?? null,
          turnaroundTime: v.turnaroundTime,
          method: v.method.ar || v.method.en ? v.method : null,
          defaultPrice: v.defaultPrice,
        };
        // Parameters ride along only on create; edits go through their own
        // endpoints from the parameters tab.
        if (!v.id) body.parameters = v.parameters ?? [];
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.tests.saved',
      embedded: true,
    }),
  ],
})
export class TestFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    TestDefinitionRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<TestModalData>(DIALOG_DATA).value === 'new';

  protected readonly sampleTypes = SAMPLE_TYPES;
  protected readonly valueTypes = VALUE_TYPES;
  protected readonly referenceGenders = REFERENCE_GENDERS;

  private readonly api = inject(TestDefinitionsApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly modals = inject(ModalService);
  private readonly lang = inject(LangService);

  protected get parameters(): FormArray<FormGroup> {
    return this.form.get('parameters') as FormArray<FormGroup>;
  }

  protected readonly parameterCount = computed(() => this.parameters.length);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close());

    // On edit, the parameters come from their own endpoint — the definition
    // payload does not always populate them.
    const { value } = inject<TestModalData>(DIALOG_DATA);
    if (value !== 'new') {
      this.api
        .parameters(value)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((parameters) => {
          this.parameters.clear();
          for (const parameter of [...(parameters ?? [])].sort((a, b) => a.order - b.order)) {
            this.parameters.push(
              this.parameterGroup({
                _id: parameter._id,
                nameAr: parameter.name.ar,
                nameEn: parameter.name.en,
                code: parameter.code,
                unit: parameter.unit ?? '',
                valueType: parameter.valueType,
                order: parameter.order,
                ranges: parameter.referenceRanges ?? [],
              }),
            );
          }
        });
    }
  }

  /** One parameter row, with its own list of reference ranges. */
  private parameterGroup(seed: {
    _id?: ObjectId;
    nameAr: string;
    nameEn: string;
    code: string;
    unit: string;
    valueType: string;
    order: number;
    ranges: {
      gender: string;
      ageFrom: number;
      ageTo: number;
      normalFrom: number;
      normalTo: number;
      criticalLow?: number | null;
      criticalHigh?: number | null;
    }[];
  }): FormGroup {
    return this.fb.group({
      _id: this.fb.control<ObjectId | null>(seed._id ?? null),
      name: this.fb.group({
        ar: this.fb.control(seed.nameAr, Validators.required),
        en: this.fb.control(seed.nameEn, Validators.required),
      }),
      code: this.fb.control(seed.code, Validators.required),
      unit: this.fb.control(seed.unit),
      valueType: this.fb.control(seed.valueType, Validators.required),
      order: this.fb.control(seed.order),
      referenceRanges: this.fb.array<FormGroup>(
        seed.ranges.map((range) => this.rangeGroup(range)),
      ),
    });
  }

  private rangeGroup(seed: {
    gender: string;
    ageFrom: number;
    ageTo: number;
    normalFrom: number;
    normalTo: number;
    criticalLow?: number | null;
    criticalHigh?: number | null;
  }): FormGroup {
    return this.fb.group({
      gender: this.fb.control(seed.gender),
      ageFrom: this.fb.control(seed.ageFrom),
      ageTo: this.fb.control(seed.ageTo),
      normalFrom: this.fb.control(seed.normalFrom),
      normalTo: this.fb.control(seed.normalTo),
      criticalLow: this.fb.control<number | null>(seed.criticalLow ?? null),
      criticalHigh: this.fb.control<number | null>(seed.criticalHigh ?? null),
    });
  }

  protected rangesOf(parameter: FormGroup): FormArray<FormGroup> {
    return parameter.get('referenceRanges') as FormArray<FormGroup>;
  }

  protected addParameter(): void {
    this.parameters.push(
      this.parameterGroup({
        nameAr: '',
        nameEn: '',
        code: '',
        unit: '',
        valueType: 'numeric',
        order: this.parameters.length + 1,
        ranges: [],
      }),
    );
    this.parameters.markAsDirty();
  }

  protected removeParameter(index: number): void {
    const group = this.parameters.at(index);
    const id = group.get('_id')?.value as ObjectId | null;

    // A saved parameter is a resource of its own — delete it server-side.
    if (id) {
      this.api
        .removeParameter(id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.parameters.removeAt(index));
      return;
    }
    this.parameters.removeAt(index);
    this.parameters.markAsDirty();
  }

  protected addRange(parameter: FormGroup): void {
    this.rangesOf(parameter).push(
      this.rangeGroup({
        gender: 'both',
        ageFrom: 0,
        ageTo: 120,
        normalFrom: 0,
        normalTo: 0,
        criticalLow: null,
        criticalHigh: null,
      }),
    );
    parameter.markAsDirty();
  }

  protected removeRange(parameter: FormGroup, index: number): void {
    this.rangesOf(parameter).removeAt(index);
    parameter.markAsDirty();
  }

  /**
   * Persist one parameter on an existing test. New rows POST under the
   * definition; saved rows PATCH their own id.
   */
  /**
   * Open the profile-based reference values for one saved parameter (API guide
   * section 13). Only reachable once the parameter has an id: the values are a
   * separate resource keyed by parameter, so there is nothing to attach them to
   * until it exists.
   *
   * The legacy gender+age bands edited above and these profile rows are two
   * different mechanisms — a parameter with any profile row is judged by the
   * profiles, and `source: 'legacy'` on a result means it still falls back to
   * the bands.
   */
  protected openReferences(index: number): void {
    const group = this.parameters.at(index);
    const raw = group.getRawValue() as {
      _id: ObjectId | null;
      name: { ar: string; en: string };
      code: string;
      unit: string;
      valueType: string;
    };
    if (!raw._id) return;

    this.modals.open(
      ParameterReferencesModal,
      {
        data: {
          parameterId: raw._id,
          parameterLabel: `${localize(raw.name, this.lang.lang())} · ${raw.code}`,
          unit: raw.unit || null,
          valueType: raw.valueType as ValueType,
        } satisfies ParameterReferencesData,
      },
      'top',
    );
  }

  /** A parameter only has reference values once it has been saved. */
  protected parameterId(index: number): ObjectId | null {
    return (this.parameters.at(index).getRawValue() as { _id: ObjectId | null })._id;
  }

  protected saveParameter(index: number): void {
    const testId = this.form.get('id')?.value as ObjectId | null;
    if (!testId) return;

    const group = this.parameters.at(index);
    if (group.invalid) {
      group.markAllAsTouched();
      return;
    }

    const raw = group.getRawValue() as {
      _id: ObjectId | null;
      name: { ar: string; en: string };
      code: string;
      unit: string;
      valueType: string;
      order: number;
      referenceRanges: Record<string, unknown>[];
    };
    const payload = {
      name: raw.name,
      code: raw.code,
      unit: raw.unit || null,
      valueType: raw.valueType as never,
      order: raw.order,
      referenceRanges: raw.referenceRanges as never,
    };

    const request = raw._id
      ? this.api.updateParameter(raw._id, payload)
      : this.api.addParameter(testId, payload);

    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      group.get('_id')?.setValue(saved._id);
      group.markAsPristine();
    });
  }
}
