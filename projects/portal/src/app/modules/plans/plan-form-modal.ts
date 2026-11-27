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
import { of, startWith } from 'rxjs';
import { LocalizedPipe } from '@space/core-translate';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Datepicker, Option, SaControl, Select, Selection } from '@space/ui';

import { LocalizedText, ObjectId } from '../../core/models/admin.models';
import { COUNTRIES, COUNTRY_CODES, CountryCode, countryOf, sellsOnline } from '../../core/models/countries';
import { ChoiceChips } from '../../shared/choice-chips/choice-chips';
import { PlansApi } from './data-access/plans.api';
import {
  featureCodes,
  FeatureGroup,
  PLAN_HOSTINGS,
  PLAN_LICENCE_EDITIONS,
  PlanHosting,
  PlanLicenceEdition,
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
  hosting: PlanHosting;
  oneTimePrice: number;
  offerPrice: number | string | null;
  offerEndsOn: string | null;
  licenceEdition: PlanLicenceEdition;
  maxDevices: number | string | null;
  country: CountryCode;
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
    ChoiceChips,
    Select,
    Option,
    Datepicker,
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
          // An offline package: bought once, with an offer below the official price while it lasts.
          hosting: fb.control<PlanHosting>('online'),
          oneTimePrice: fb.control(0, Validators.min(0)),
          offerPrice: fb.control<number | string | null>(null, Validators.min(0)),
          offerEndsOn: fb.control<string | null>(null),
          licenceEdition: fb.control<PlanLicenceEdition>('offline-host'),
          maxDevices: fb.control<number | string | null>(null, Validators.min(0)),
          // Where it is sold — chosen once; its money follows it (the server writes `currency` from it).
          country: fb.control<CountryCode>('EG'),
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
              hosting: row.hosting ?? 'online',
              oneTimePrice: row.oneTimePrice ?? 0,
              offerPrice: row.offerPrice ?? null,
              offerEndsOn: row.offerEndsOn ?? null,
              licenceEdition: row.licenceEdition ?? 'offline-host',
              maxDevices: row.maxDevices ?? null,
              country: countryOf(row.country),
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
              hosting: 'online',
              oneTimePrice: 0,
              offerPrice: null,
              offerEndsOn: null,
              licenceEdition: 'offline-host',
              maxDevices: null,
              country: 'EG',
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

        // Offline: bought once — no month, no subscription trial; the server sets every feature.
        const offline = v.hosting === 'offline';
        const orNull = (raw: unknown) => (raw === null || raw === undefined || raw === '' ? null : Number(raw));
        const body: PlanPayload = {
          name: v.name,
          code: v.code.trim().toUpperCase(),
          ...description,
          features: v.features,
          limits,
          monthlyPrice: offline ? 0 : Number(v.monthlyPrice) || 0,
          yearlyPrice: Number(v.yearlyPrice) || 0,
          hosting: v.hosting,
          ...(offline
            ? {
                oneTimePrice: Number(v.oneTimePrice) || 0,
                offerPrice: orNull(v.offerPrice),
                offerEndsOn: v.offerEndsOn || null,
                licenceEdition: v.licenceEdition,
                // One PC pairs with nothing.
                maxDevices: v.licenceEdition === 'offline-host' ? orNull(v.maxDevices) : null,
              }
            : {}),
          country: countryOf(v.country),
          currency: COUNTRIES[countryOf(v.country)].currency,
          isPublic: v.isPublic,
          trialDays: offline ? 0 : Number(v.trialDays) || 0,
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
  /** What an offline licence limits: its users and branches; visits and storage are the PC's own. */
  protected readonly offlineLimitKeys: readonly PlanLimitKey[] = ['users', 'branches'];
  protected readonly countries = COUNTRY_CODES;
  protected readonly editions = PLAN_LICENCE_EDITIONS;

  private readonly api = inject(PlansApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly country = signal<CountryCode>('EG');
  /** Qatar sells nothing online (`countries.ts`): its packages are offline only. */
  protected readonly hostings = computed<readonly PlanHosting[]>(() => (sellsOnline(this.country()) ? PLAN_HOSTINGS : ['offline']));
  protected readonly hosting = signal<PlanHosting>('online');
  protected readonly edition = signal<PlanLicenceEdition>('offline-host');
  protected readonly offline = computed(() => this.hosting() === 'offline');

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

    // A country's money is its packages' currency; a country with nothing online makes the package offline.
    const country = this.form.get('country')!;
    country.valueChanges.pipe(startWith(country.value), takeUntilDestroyed(this.destroyRef)).subscribe((value: CountryCode) => {
      const code = countryOf(value);
      this.country.set(code);
      this.form.get('currency')!.setValue(COUNTRIES[code].currency, { emitEvent: false });
      if (!sellsOnline(code) && this.form.get('hosting')!.value !== 'offline') this.form.get('hosting')!.setValue('offline');
    });

    // Offline is every feature (the server writes them), so the picker and its 'at least one' rule go.
    const hosting = this.form.get('hosting')!;
    hosting.valueChanges.pipe(startWith(hosting.value), takeUntilDestroyed(this.destroyRef)).subscribe((value: PlanHosting) => {
      this.hosting.set(value);
      const features = this.form.get('features')!;
      features.setValidators(value === 'offline' ? [] : [Validators.required]);
      features.updateValueAndValidity({ emitEvent: false });
    });
    const edition = this.form.get('licenceEdition')!;
    edition.valueChanges
      .pipe(startWith(edition.value), takeUntilDestroyed(this.destroyRef))
      .subscribe((value: PlanLicenceEdition) => this.edition.set(value));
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
