import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import {
  excludesFemaleConditions,
  withoutExcludedConditions,
} from '@space/core-lab-catalogue';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select } from '@space/ui';

import { LocalizedText, ObjectId } from '../../core/models/lis.models';
import {
  AGE_UNITS,
  AgeUnit,
  CYCLE_PHASES,
  CyclePhase,
  MENOPAUSAL_STATUSES,
  MenopausalStatus,
  ProfileGender,
  TRIMESTERS,
  Trimester,
} from '../../core/models/lis.enums';
import { ReferenceProfilesApi } from './data-access/reference-profiles.api';
import {
  ReferenceConditions,
  ReferenceProfilePayload,
  ReferenceProfileRow,
} from './data-access/reference-profiles.models';
import { ConditionsSummary } from './conditions-summary';

interface ProfileModalData {
  value: string;
}

/**
 * The form value. Every condition is a plain control with `''` for "not a
 * condition", because an omitted condition means something specific in this API:
 * it does not constrain. `submit` turns the blanks back into absent keys.
 */
interface ProfileFormValue {
  id: ObjectId | null;
  name: LocalizedText;
  code: string;
  description: string;
  gender: string;
  ageFrom: number | null;
  ageTo: number | null;
  ageUnit: string;
  pregnant: string;
  trimester: string;
  menopausalStatus: string;
  cyclePhase: string;
}

/**
 * Create / edit a reference profile (API guide section 13).
 *
 * The conditions describe a POPULATION, never a number — the values live on each
 * parameter, configured against this profile. Four rules the form has to hold:
 *
 *  - a blank condition is omitted from the payload, not sent as null: an omitted
 *    condition does not constrain, which is how a generic profile becomes the
 *    fallback for a specific one;
 *  - an age band must carry a unit AND at least one bound, or the server rejects
 *    it with 422 — pediatric bands need day/month precision;
 *  - trimester is a condition here, and a visit records it directly at
 *    reception (older visits carry weeks, from which the backend derives it);
 *  - a MALE profile carries none of the women-only conditions (pregnancy,
 *    trimester, menopausal status, cycle phase). They are hidden, cleared the
 *    moment gender becomes male, and stripped from the payload — a male profile
 *    that kept one would match no patient at all, and nothing would say so. The
 *    rule is shared with the portal's profile form (`@space/core-lab-catalogue`).
 */
@Component({
  selector: 'app-reference-profile-form-modal',
  templateUrl: './reference-profile-form-modal.html',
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
    ConditionsSummary,
  ],
  providers: [
    provideFormStore<ReferenceProfileRow | null, ReferenceProfileRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          code: fb.control(''),
          description: fb.control(''),

          // ----- conditions ('' = does not constrain) -----------------------
          gender: fb.control(''),
          ageFrom: fb.control<number | null>(null, Validators.min(0)),
          ageTo: fb.control<number | null>(null, Validators.min(0)),
          // Defaulted rather than blank: a band without a unit is a 422, and
          // years is the band a lab writes most often.
          ageUnit: fb.control('year'),
          pregnant: fb.control(''),
          trimester: fb.control(''),
          menopausalStatus: fb.control(''),
          cyclePhase: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<ProfileModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(ReferenceProfilesApi).get(value);
      },
      toForm: (row) => {
        const conditions = row?.conditions ?? {};
        return {
          id: row?._id ?? null,
          name: row?.name ?? { ar: '', en: '' },
          code: row?.code ?? '',
          description: row?.description ?? '',
          gender: conditions.gender ?? '',
          ageFrom: conditions.age?.from ?? null,
          ageTo: conditions.age?.to ?? null,
          ageUnit: conditions.age?.unit ?? 'year',
          pregnant:
            conditions.pregnant === undefined ? '' : conditions.pregnant ? 'true' : 'false',
          trimester: conditions.trimester ? String(conditions.trimester) : '',
          menopausalStatus: conditions.menopausalStatus ?? '',
          cyclePhase: conditions.cyclePhase ?? '',
        };
      },
      submit: (value) => {
        const v = value as unknown as ProfileFormValue;
        const api = inject(ReferenceProfilesApi);

        const body: ReferenceProfilePayload = {
          name: v.name,
          conditions: toConditions(v),
          ...(v.code ? { code: v.code.trim().toUpperCase() } : {}),
          ...(v.description ? { description: v.description } : {}),
        };

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.referenceProfiles.saved',
      embedded: true,
    }),
  ],
})
export class ReferenceProfileFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    ReferenceProfileRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ProfileModalData>(DIALOG_DATA).value === 'new';

  protected readonly ageUnits = AGE_UNITS;
  protected readonly trimesters = TRIMESTERS;
  protected readonly menopausalStatuses = MENOPAUSAL_STATUSES;
  protected readonly cyclePhases = CYCLE_PHASES;

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      // A truthy result tells the list behind this modal a save landed.
      .subscribe(() => this.dialogRef.close(true));

    // The moment gender becomes male, the women-only values go — so nothing
    // chosen while it was female is saved invisibly behind the hidden controls.
    this.form
      .get('gender')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((gender) => {
        if (!excludesFemaleConditions(gender)) return;
        this.form.patchValue(
          { pregnant: '', trimester: '', menopausalStatus: '', cyclePhase: '' },
          { emitEvent: false },
        );
      });
  }

  /** A male profile: the women-only conditions are not offered. */
  protected isMale(): boolean {
    return excludesFemaleConditions(this.form.get('gender')?.value as string);
  }

  /** Live preview of what the typed conditions actually mean. */
  protected preview(): ReferenceConditions {
    return toConditions(this.form.getRawValue() as unknown as ProfileFormValue);
  }
}

/**
 * Form value → API conditions. A blank control is left OUT of the object rather
 * than sent as null, because an omitted condition does not constrain — that is
 * what makes a generic profile the fallback for a specific one.
 *
 * Shared by `submit` and the live preview so the chips can never disagree with
 * what gets saved — including the women-only conditions a male profile drops.
 */
function toConditions(v: ProfileFormValue): ReferenceConditions {
  const conditions: ReferenceConditions = {};

  if (v.gender) conditions.gender = v.gender as ProfileGender;

  // Only send a band when a bound was given: the unit control always holds a
  // value, and `{ unit }` on its own is rejected with 422.
  if (v.ageFrom !== null || v.ageTo !== null) {
    conditions.age = {
      ...(v.ageFrom !== null ? { from: v.ageFrom } : {}),
      ...(v.ageTo !== null ? { to: v.ageTo } : {}),
      unit: (v.ageUnit || 'year') as AgeUnit,
    };
  }

  if (v.pregnant) conditions.pregnant = v.pregnant === 'true';
  if (v.trimester) conditions.trimester = Number(v.trimester) as Trimester;
  if (v.menopausalStatus) conditions.menopausalStatus = v.menopausalStatus as MenopausalStatus;
  if (v.cyclePhase) conditions.cyclePhase = v.cyclePhase as CyclePhase;

  return withoutExcludedConditions(conditions, v.gender);
}
