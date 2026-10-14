import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import {
  excludesFemaleConditions,
  withoutExcludedConditions,
} from '@space/core-lab-catalogue';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select, Selection } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/admin.models';
import { TemplateProfilesApi } from '../data-access/catalogue-templates.api';
import {
  AGE_UNITS,
  AgeUnit,
  CYCLE_PHASES,
  CyclePhase,
  MENOPAUSAL_STATUSES,
  MenopausalStatus,
  ReferenceConditions,
  REFERENCE_GENDERS,
  ReferenceGender,
  TemplateProfilePayload,
  TemplateProfileRow,
} from '../data-access/catalogue-templates.models';

interface ProfileModalData {
  value: string;
}

interface ProfileFormValue {
  id: ObjectId | null;
  name: LocalizedText;
  code: string;
  description: string;
  gender: ReferenceGender | '';
  ageFrom: number | null;
  ageTo: number | null;
  ageUnit: AgeUnit;
  pregnant: boolean;
  trimester: number | null;
  menopausalStatus: MenopausalStatus | '';
  cyclePhase: CyclePhase | '';
  isActive: boolean;
}

/**
 * Create or edit a reference profile.
 *
 * Every condition left blank WIDENS the profile. A profile with nothing set
 * matches any patient, which makes it the fallback rather than an override —
 * at result time the most specific matching profile wins, so a general profile
 * never shadows a tuned one.
 *
 * The age band is flattened into three controls here and folded back into the
 * nested `conditions.age` object on submit, because the server rejects an age
 * condition with neither bound: `unit` alone is not a condition, it is the unit
 * a condition would be expressed in.
 *
 * For a MALE profile the women-only conditions — pregnancy, trimester,
 * menopausal status, cycle phase — are hidden, cleared when gender becomes
 * male, and stripped again on submit. A male profile that kept one would match
 * no patient at all, silently. The rule is shared with the dashboard's profile
 * form (`@space/core-lab-catalogue`).
 */
@Component({
  selector: 'app-template-profile-form-modal',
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
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell
        [title]="isNew ? t('portal.catalogue.profiles.add') : t('portal.catalogue.profiles.edit')"
        size="lg"
        variant="top"
      >
        <form appForm [formGroup]="form" class="grid gap-4">
          <div formGroupName="name" class="grid gap-4 sm:grid-cols-2">
            <sa-control
              formControlName="ar"
              [required]="true"
              [label]="t('portal.catalogue.fields.nameAr')"
            ></sa-control>
            <sa-control
              formControlName="en"
              [required]="true"
              [label]="t('portal.catalogue.fields.nameEn')"
            ></sa-control>
          </div>

          <div class="grid gap-4 sm:grid-cols-2">
            <sa-control
              formControlName="code"
              autocomplete="off"
              [required]="true"
              [label]="t('portal.catalogue.fields.code')"
              [hint]="t('portal.catalogue.fields.codeHint')"
            ></sa-control>
            <sa-control
              formControlName="description"
              [label]="t('portal.catalogue.profiles.fields.description')"
            ></sa-control>
          </div>

          <!-- ----- conditions ------------------------------------------- -->
          <div>
            <h4 class="text-sm font-medium text-ink">
              {{ t('portal.catalogue.profiles.conditionsTitle') }}
            </h4>
            <!--
              Blank widens. A profile with no conditions matches everyone and
              acts as the fallback; anything narrower beats it at result time.
            -->
            <p class="text-xs text-ink-secondary">
              {{ t('portal.catalogue.profiles.conditionsHint') }}
            </p>
          </div>

          @if (isFallback()) {
            <sa-alert color="primary">
              {{ t('portal.catalogue.profiles.fallbackNote') }}
            </sa-alert>
          }

          <div class="grid gap-4 sm:grid-cols-2">
            <sa-select formControlName="gender" [label]="t('portal.catalogue.profiles.fields.gender')">
              <sa-option value="" [label]="t('portal.catalogue.profiles.anyValue')"></sa-option>
              @for (gender of genders; track gender) {
                <sa-option
                  [value]="gender"
                  [label]="t('portal.catalogue.gender.' + gender)"
                ></sa-option>
              }
            </sa-select>

            @if (!isMale()) {
              <sa-select
                formControlName="menopausalStatus"
                [label]="t('portal.catalogue.profiles.fields.menopausalStatus')"
              >
                <sa-option value="" [label]="t('portal.catalogue.profiles.anyValue')"></sa-option>
                @for (status of menopausalStatuses; track status) {
                  <sa-option
                    [value]="status"
                    [label]="t('portal.catalogue.menopausal.' + status)"
                  ></sa-option>
                }
              </sa-select>
            }
          </div>

          <div class="grid gap-4 sm:grid-cols-3">
            <sa-control
              formControlName="ageFrom"
              type="number"
              [min]="0"
              [label]="t('portal.catalogue.profiles.fields.ageFrom')"
            ></sa-control>
            <sa-control
              formControlName="ageTo"
              type="number"
              [min]="0"
              [label]="t('portal.catalogue.profiles.fields.ageTo')"
            ></sa-control>
            <sa-select formControlName="ageUnit" [label]="t('portal.catalogue.profiles.fields.ageUnit')">
              @for (unit of ageUnits; track unit) {
                <sa-option [value]="unit" [label]="t('portal.catalogue.ageUnit.' + unit)"></sa-option>
              }
            </sa-select>
          </div>

          <!-- Women-only conditions: not offered on a male profile. -->
          @if (!isMale()) {
            <div class="grid gap-4 sm:grid-cols-2">
              <sa-select
                formControlName="cyclePhase"
                [label]="t('portal.catalogue.profiles.fields.cyclePhase')"
              >
                <sa-option value="" [label]="t('portal.catalogue.profiles.anyValue')"></sa-option>
                @for (phase of cyclePhases; track phase) {
                  <sa-option
                    [value]="phase"
                    [label]="t('portal.catalogue.cyclePhase.' + phase)"
                  ></sa-option>
                }
              </sa-select>

              <sa-control
                formControlName="trimester"
                type="number"
                [min]="1"
                [max]="3"
                [label]="t('portal.catalogue.profiles.fields.trimester')"
              ></sa-control>
            </div>

            <div class="rounded-lg border border-edge p-3">
              <sa-selection type="switch" formControlName="pregnant">
                <span class="text-sm text-ink">
                  {{ t('portal.catalogue.profiles.fields.pregnant') }}
                </span>
              </sa-selection>
            </div>
          }

          <div class="rounded-lg border border-edge p-3">
            <sa-selection type="switch" formControlName="isActive">
              <span class="text-sm text-ink">{{ t('portal.catalogue.fields.isActive') }}</span>
            </sa-selection>
          </div>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<TemplateProfileRow | null, TemplateProfileRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          code: fb.control('', [Validators.required, Validators.pattern(/^[A-Za-z0-9_-]+$/)]),
          description: fb.control(''),
          gender: fb.control<ReferenceGender | ''>(''),
          ageFrom: fb.control<number | null>(null),
          ageTo: fb.control<number | null>(null),
          ageUnit: fb.control<AgeUnit>('year'),
          pregnant: fb.control(false),
          trimester: fb.control<number | null>(null),
          menopausalStatus: fb.control<MenopausalStatus | ''>(''),
          cyclePhase: fb.control<CyclePhase | ''>(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<ProfileModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(TemplateProfilesApi).get(value);
      },
      toForm: (row) => {
        const c: ReferenceConditions = row?.conditions ?? {};
        return row
          ? {
              id: row._id,
              name: row.name,
              code: row.code,
              description: row.description ?? '',
              gender: c.gender ?? '',
              ageFrom: c.age?.from ?? null,
              ageTo: c.age?.to ?? null,
              ageUnit: c.age?.unit ?? 'year',
              pregnant: !!c.pregnant,
              trimester: c.trimester ?? null,
              menopausalStatus: c.menopausalStatus ?? '',
              cyclePhase: c.cyclePhase ?? '',
              isActive: row.isActive !== false,
            }
          : {
              id: null,
              name: { ar: '', en: '' },
              code: '',
              description: '',
              gender: '',
              ageFrom: null,
              ageTo: null,
              ageUnit: 'year',
              pregnant: false,
              trimester: null,
              menopausalStatus: '',
              cyclePhase: '',
              isActive: true,
            };
      },
      submit: (value) => {
        const v = value as unknown as ProfileFormValue;
        const api = inject(TemplateProfilesApi);

        const blank = (x: unknown) => x === null || x === undefined || x === '';
        const num = (x: number | null) => (blank(x) ? null : Number(x));

        const from = num(v.ageFrom);
        const to = num(v.ageTo);

        // Every unset condition is OMITTED rather than sent as null: omitting
        // widens the profile, which is what a blank control means. The age
        // condition is only sent when at least one bound exists — `unit` alone
        // is not a condition and the server rejects it.
        const conditions: ReferenceConditions = {
          ...(v.gender ? { gender: v.gender } : {}),
          ...(from !== null || to !== null
            ? {
                age: {
                  ...(from !== null ? { from } : {}),
                  ...(to !== null ? { to } : {}),
                  unit: v.ageUnit,
                },
              }
            : {}),
          ...(v.pregnant ? { pregnant: true } : {}),
          ...(num(v.trimester) !== null ? { trimester: num(v.trimester) } : {}),
          ...(v.menopausalStatus ? { menopausalStatus: v.menopausalStatus } : {}),
          ...(v.cyclePhase ? { cyclePhase: v.cyclePhase } : {}),
        };

        const body: TemplateProfilePayload = {
          name: v.name,
          code: v.code.trim().toUpperCase(),
          // A male profile never carries the women-only conditions, whatever a
          // hidden control still held — the shared rule, applied once more.
          conditions: withoutExcludedConditions(conditions, v.gender),
          ...(v.description.trim() ? { description: v.description.trim() } : {}),
          isActive: v.isActive,
        };

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'portal.catalogue.profiles.saved',
      embedded: true,
    }),
  ],
})
export class TemplateProfileFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    TemplateProfileRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ProfileModalData>(DIALOG_DATA).value === 'new';

  protected readonly genders = REFERENCE_GENDERS;
  protected readonly ageUnits = AGE_UNITS;
  protected readonly menopausalStatuses = MENOPAUSAL_STATUSES;
  protected readonly cyclePhases = CYCLE_PHASES;

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  private readonly value = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });

  /** A male profile: the women-only conditions are hidden and cleared. */
  protected readonly isMale = computed(() =>
    excludesFemaleConditions((this.value() as Partial<ProfileFormValue>)?.gender),
  );

  /** No condition set at all — the profile that matches everyone. */
  protected readonly isFallback = computed(() => {
    const v = this.value() as Partial<ProfileFormValue>;
    return (
      !v?.gender &&
      v?.ageFrom == null &&
      v?.ageTo == null &&
      !v?.pregnant &&
      v?.trimester == null &&
      !v?.menopausalStatus &&
      !v?.cyclePhase
    );
  });

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));

    // The moment gender becomes male, the women-only values go — so nothing
    // typed while it was female is saved invisibly behind the hidden controls.
    this.form
      .get('gender')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((gender) => {
        if (!excludesFemaleConditions(gender)) return;
        this.form.patchValue(
          { pregnant: false, trimester: null, menopausalStatus: '', cyclePhase: '' },
          { emitEvent: false },
        );
      });
  }
}
