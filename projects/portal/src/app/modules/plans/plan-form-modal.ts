import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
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
import { LocalizedPipe } from '@space/core-translate';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, SaControl, Selection } from '@space/ui';

import { LocalizedText, ObjectId } from '../../core/models/admin.models';
import { PlansApi } from './data-access/plans.api';
import {
  featureCodes,
  FeatureGroup,
  PlanLimitKey,
  PlanLimits,
  PlanPayload,
  PlanRow,
  PLAN_LIMIT_KEYS,
} from './data-access/plans.models';

interface PlanModalData {
  value: string;
}

/** The form value, spelled out so `submit` does not have to guess. */
interface PlanFormValue {
  id: ObjectId | null;
  name: LocalizedText;
  code: string;
  description: LocalizedText;
  features: string[];
  limits: Record<PlanLimitKey, number | null>;
  monthlyPrice: number;
  yearlyPrice: number;
  currency: string;
  isPublic: boolean;
  trialDays: number;
  sortOrder: number;
}

/**
 * Create or edit a package.
 *
 * The features picker is fetched from `GET /plans/features` — the server's own
 * `FEATURES`, grouped and already labelled in both languages. Fetching it rather
 * than mirroring the table here means the editor can never offer a code the
 * server's enum would reject, and a feature added on the backend becomes
 * sellable without a frontend release. It is the same reasoning, and the same
 * shape, as the operator-role permission picker.
 *
 * Codes a loaded plan carries that the catalogue does not list are KEPT and
 * flagged rather than silently dropped: an older portal build must not be able
 * to strip a newer entitlement off a live package just by saving it.
 *
 * Two rules the quota inputs encode:
 *
 *  - **Blank means unlimited, and is sent as `null`.** `0` is a different thing
 *    — "none allowed" — and the two must never be conflated.
 *  - **Editing a plan does not re-entitle its subscribers.** A subscription
 *    copies features and limits at activation, so changes here reach a lab only
 *    when its subscription is next renewed or changed. That is deliberate: a
 *    lab bought the plan as it stood the day it subscribed.
 */
@Component({
  selector: 'app-plan-form-modal',
  templateUrl: './plan-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Selection,
    Btn,
    Badge,
    Alert,
    LocalizedPipe,
  ],
  providers: [
    provideFormStore<PlanRow | null, PlanRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          code: fb.control('', [
            Validators.required,
            // The server uppercases it; the pattern keeps a typed code from
            // arriving with spaces that would not survive the round trip.
            Validators.pattern(/^[A-Za-z0-9_-]+$/),
          ]),
          description: fb.group({ ar: fb.control(''), en: fb.control('') }),
          features: fb.control<string[]>([], Validators.required),
          // A blank quota is unlimited, so these are nullable rather than 0.
          limits: fb.group({
            users: fb.control<number | null>(null),
            branches: fb.control<number | null>(null),
            visitsPerMonth: fb.control<number | null>(null),
            storageMb: fb.control<number | null>(null),
          }),
          monthlyPrice: fb.control(0, Validators.min(0)),
          yearlyPrice: fb.control(0, Validators.min(0)),
          currency: fb.control('EGP', Validators.required),
          isPublic: fb.control(true),
          trialDays: fb.control(14, Validators.min(0)),
          sortOrder: fb.control(0),
        });
      },
      load: () => {
        const { value } = inject<PlanModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(PlansApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              code: row.code,
              description: row.description ?? { ar: '', en: '' },
              features: row.features ?? [],
              limits: {
                users: row.limits?.users ?? null,
                branches: row.limits?.branches ?? null,
                visitsPerMonth: row.limits?.visitsPerMonth ?? null,
                storageMb: row.limits?.storageMb ?? null,
              },
              monthlyPrice: row.monthlyPrice ?? 0,
              yearlyPrice: row.yearlyPrice ?? 0,
              currency: row.currency ?? 'EGP',
              isPublic: row.isPublic ?? true,
              trialDays: row.trialDays ?? 14,
              sortOrder: row.sortOrder ?? 0,
            }
          : {
              id: null,
              name: { ar: '', en: '' },
              code: '',
              description: { ar: '', en: '' },
              features: [],
              limits: { users: null, branches: null, visitsPerMonth: null, storageMb: null },
              monthlyPrice: 0,
              yearlyPrice: 0,
              currency: 'EGP',
              isPublic: true,
              trialDays: 14,
              sortOrder: 0,
            },
      submit: (value) => {
        const v = value as unknown as PlanFormValue;
        const api = inject(PlansApi);

        // A blank quota input yields '' or null from the control; both mean
        // UNLIMITED and are sent as null. `0` is left alone — it is a real cap
        // of "none allowed" and a genuinely different entitlement.
        const limits: PlanLimits = {};
        for (const key of PLAN_LIMIT_KEYS) {
          const raw = v.limits?.[key];
          limits[key] = raw === null || (raw as unknown) === '' ? null : Number(raw);
        }

        // An empty bilingual description is dropped rather than sent as two
        // empty strings, which would store a blank and read back as "set".
        const description =
          v.description?.ar || v.description?.en ? { description: v.description } : {};

        const body: PlanPayload = {
          name: v.name,
          code: v.code.trim().toUpperCase(),
          ...description,
          features: v.features,
          limits,
          monthlyPrice: Number(v.monthlyPrice) || 0,
          yearlyPrice: Number(v.yearlyPrice) || 0,
          currency: v.currency.trim().toUpperCase(),
          isPublic: v.isPublic,
          trialDays: Number(v.trialDays) || 0,
          sortOrder: Number(v.sortOrder) || 0,
        };

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'portal.plans.saved',
      embedded: true,
    }),
  ],
})
export class PlanFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<PlanRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<PlanModalData>(DIALOG_DATA).value === 'new';
  protected readonly limitKeys = PLAN_LIMIT_KEYS;

  private readonly api = inject(PlansApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly catalogue = signal<readonly FeatureGroup[]>([]);
  protected readonly catalogueLoading = signal(true);

  /** The granted codes, mirrored from the form control for fast lookups. */
  private readonly granted = signal<ReadonlySet<string>>(new Set());
  protected readonly grantedCount = computed(() => this.granted().size);

  /** Codes on the plan that this catalogue does not list — kept on save. */
  protected readonly unknownCodes = computed(() => {
    const known = featureCodes(this.catalogue());
    if (!known.length) return [];
    return [...this.granted()].filter((code) => !known.includes(code));
  });

  constructor() {
    this.api
      .featureCatalogue()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (catalogue) => {
          this.catalogue.set(catalogue);
          this.catalogueLoading.set(false);
        },
        error: () => this.catalogueLoading.set(false),
      });

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      // A truthy result tells the list behind this modal a save landed.
      .subscribe(() => this.dialogRef.close(true));

    this.form
      .get('features')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((codes: string[] | null) => this.granted.set(new Set(codes ?? [])));
  }

  protected has(code: string): boolean {
    return this.granted().has(code);
  }

  protected toggle(code: string, checked: boolean): void {
    const next = new Set(this.granted());
    if (checked) next.add(code);
    else next.delete(code);
    this.commit(next);
  }

  /** Whole-group toggle — the fastest way to build a package. */
  protected toggleGroup(group: FeatureGroup, checked: boolean): void {
    const next = new Set(this.granted());
    for (const feature of group.features) {
      if (checked) next.add(feature.code);
      else next.delete(feature.code);
    }
    this.commit(next);
  }

  protected groupState(group: FeatureGroup): 'none' | 'some' | 'all' {
    const owned = group.features.filter((feature) => this.has(feature.code)).length;
    if (owned === 0) return 'none';
    return owned === group.features.length ? 'all' : 'some';
  }

  private commit(codes: Set<string>): void {
    const control = this.form.get('features');
    control?.setValue([...codes]);
    control?.markAsDirty();
  }
}
