import { DIALOG_DATA } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { startWith } from 'rxjs';
import { LocalizedPipe } from '@space/core-translate';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, Datepicker, Option, SaControl, Select, Selection } from '@space/ui';

import { ObjectId } from '../../../core/models/admin.models';
import { PlansApi } from '../../plans/data-access/plans.api';
import { FeatureGroup } from '../../plans/data-access/plans.models';
import { TenantsApi } from '../data-access/tenants.api';
import {
  ActivationRequestFile,
  CreateActivationPayload,
  CreatedActivation,
  IssueLicencePayload,
  IssuedLicence,
  LicenceDefaults,
  BRANCH_EDITION,
  LicenceEdition,
  OfflineLicence,
  SPACE_LINK,
  licenceLink,
} from '../data-access/tenants.models';
import { CountryCode, countryOf } from '../../../core/models/countries';
import { LICENCE_PRESETS, OfflinePackage, daysAhead, packageFromPlan } from './offline-packages';

export interface IssueLicenceData {
  tenantId: ObjectId;
  code: string;
  /** The customer's country: only its packages are offered, in its money. Absent: Egypt. */
  country?: CountryCode;
  defaults: LicenceDefaults;
  /**
   * `activation`: the same terms for an activation key instead — no request:
   * the laboratory's server sends its own, online, when it activates.
   * `reissue`: new terms for the server `current` was issued to — no request
   * either; the laboratory's server takes the new licence from the platform.
   */
  mode?: 'licence' | 'activation' | 'reissue';
  /** `reissue`: the licence whose terms change (the customer's newest). Its terms fill the form. */
  current?: OfflineLicence;
  /**
   * A BRANCH server's licence or key (D40): the edition is `offline-branch`, Space Link is
   * required (a branch syncs through it and nothing else), no packages and no branches of its
   * own. A re-issue of a branch's licence is one by itself.
   */
  branch?: boolean;
  /**
   * `reissue` after the customer's package changed: its features, users and
   * branches come from the PACKAGE (`defaults`), not the licence being
   * replaced — the edition, the PCs and the grace stay the licence's own.
   */
  takePackage?: boolean;
}

/** Where a licence's features come from: every one, the customer's package, or the ones ticked here. */
export type FeatureSource = 'all' | 'package' | 'custom';

/** A custom feature list must name at least one feature. */
const someFeatures = (group: AbstractControl): ValidationErrors | null => {
  const value = group.value as { featureSource?: FeatureSource; features?: string[] };
  return value.featureSource === 'custom' && !value.features?.length ? { features: 'empty' } : null;
};

/**
 * Space Link's starting state (2026-12-04: a yearly subscription of its own, never in a
 * package): off on a new licence or key; on a re-issue, the current licence's end while it
 * is ahead. One included with no end (`legacy`, issued before) starts OFF — the owner's
 * call: existing laboratories do not keep it free — and the form says so beside the box.
 */
function startingLink(data: IssueLicenceData) {
  const yearAhead = daysAhead(365);
  const current = data.mode === 'reissue' ? data.current : undefined;
  // A branch server syncs through Space Link and nothing else: always on.
  if (!current) return { link: !!data.branch, linkUntil: yearAhead, legacyLink: false };
  const link = licenceLink(current);
  if (link.kind === 'until' && Date.parse(link.until) > Date.now()) return { link: true, linkUntil: link.until.slice(0, 10), legacyLink: false };
  // A branch's ended: renewed from today, a year — it is the reason the branch syncs at all.
  if (current.edition === BRANCH_EDITION) return { link: true, linkUntil: yearAhead, legacyLink: false };
  return { link: false, linkUntil: yearAhead, legacyLink: link.kind === 'legacy' };
}

/** The form's starting values: the current licence's terms when re-issuing, else the package's. */
function startingTerms(data: IssueLicenceData) {
  return { ...termsWithoutLink(data), ...startingLink(data) };
}

function termsWithoutLink(data: IssueLicenceData) {
  const { defaults, current, mode } = data;
  const fromPackage = defaults.fromPackage && Array.isArray(defaults.features) && defaults.features.length > 0;
  if (mode === 'reissue' && current && data.takePackage) {
    return {
      edition: current.edition,
      maxDevices: current.limits?.maxDevices ?? null,
      expires: defaults.expires,
      noEnd: false,
      featureSource: (fromPackage ? 'package' : 'all') as FeatureSource,
      features: Array.isArray(defaults.features) ? [...defaults.features] : [],
      users: defaults.users ?? null,
      branches: defaults.branches ?? null,
      graceDays: current.graceDays,
    };
  }
  if (mode === 'reissue' && current) {
    return {
      edition: current.edition,
      maxDevices: current.limits?.maxDevices ?? null,
      expires: current.expiresAt ? current.expiresAt.slice(0, 10) : defaults.expires,
      noEnd: current.expiresAt === null,
      featureSource: (current.features === 'all' ? 'all' : 'custom') as FeatureSource,
      features: current.features === 'all' ? [] : [...current.features],
      users: current.limits?.users ?? null,
      branches: current.limits?.branches ?? null,
      graceDays: current.graceDays,
    };
  }
  return {
    edition: (data.branch ? BRANCH_EDITION : 'offline-standalone') as LicenceEdition,
    maxDevices: null,
    expires: defaults.expires,
    noEnd: false,
    featureSource: (fromPackage ? 'package' : 'all') as FeatureSource,
    features: Array.isArray(defaults.features) ? [...defaults.features] : [],
    users: defaults.users ?? null,
    branches: defaults.branches ?? null,
    graceDays: 14,
  };
}

/** The activation request in `text`, or null when it is not one. Its signature is the server's to check. */
export function parseActivationRequest(text: string): ActivationRequestFile | null {
  try {
    const request = JSON.parse(text);
    const ok =
      request?.schema === 1 &&
      typeof request.laboratory?.id === 'string' &&
      typeof request.laboratory?.code === 'string' &&
      typeof request.installation === 'string' &&
      typeof request.installationKey === 'string' &&
      typeof request.signature === 'string';
    return ok ? (request as ActivationRequestFile) : null;
  } catch {
    return null;
  }
}

/** Not an activation request, or one made by another laboratory's server: the summary card says which. */
const requestFor = (tenantId: ObjectId) => (control: AbstractControl): ValidationErrors | null => {
  const text = String(control.value ?? '').trim();
  if (!text) return null;
  const request = parseActivationRequest(text);
  if (!request) return { request: 'invalid' };
  return request.laboratory.id === tenantId ? null : { request: 'other' };
};

const count = (value: unknown) => (value === null || value === undefined || value === '' ? undefined : Number(value));

/**
 * Issuing an offline laboratory's licence: the activation request its server
 * made (lab app → Licence → Download the activation request), and the terms.
 * The admin API checks the request's signature and that it is THIS
 * customer's, signs, and answers with the file — which the panel then saves
 * for the operator to hand over. Defaults come from the customer's package.
 *
 * The same form makes an activation key (`mode: 'activation'`), and changes a
 * running laboratory's terms (`mode: 'reissue'`) — starting from its current
 * licence, the way a feature such as WhatsApp is added to a laboratory on its
 * own server. Features are every one, the package's, or a list ticked here
 * from the platform's own catalogue (`GET /plans/features`).
 */
@Component({
  selector: 'app-issue-licence-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, LocalizedPipe, ModalShell, Form, FormSaveBar, SaControl, Select, Option, Datepicker, Selection, Alert, Btn, DatePipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t(title)" size="lg" variant="top">
        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          @if (branch) {
            <sa-alert color="primary" class="sm:col-span-2" data-branch-terms>{{ t('portal.tenants.branchServers.termsHint') }}</sa-alert>
          }
          @if (activation) {
            <p class="text-sm text-ink-secondary sm:col-span-2">{{ t(branch ? 'portal.tenants.branchServers.keyHint' : 'portal.tenants.activation.createHint') }}</p>
          } @else if (reissue) {
            <div class="grid gap-2 sm:col-span-2" data-reissue>
              <p class="text-sm text-ink-secondary">{{ t('portal.tenants.licence.reissueHint') }}</p>
              @if (data.current; as c) {
                <dl class="grid gap-x-6 gap-y-1 rounded-lg border border-edge bg-panel-secondary p-3 text-sm sm:grid-cols-2">
                  <div><dt class="text-xs text-ink-secondary">{{ t('portal.tenants.licence.fields.installation') }}</dt><dd><bdi class="font-mono text-xs">{{ c.installation.slice(0, 16) }}…</bdi></dd></div>
                  <div><dt class="text-xs text-ink-secondary">{{ t('portal.tenants.licence.columns.issuedAt') }}</dt><dd>{{ c.issuedAt | date: 'medium' }}</dd></div>
                </dl>
              }
            </div>
          } @else {
          <div class="grid gap-2 sm:col-span-2">
            <p class="text-sm text-ink-secondary">{{ t('portal.tenants.licence.requestHint') }}</p>
            <label class="inline-flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-edge px-3 py-2 text-sm text-ink hover:bg-panel-secondary">
              <input type="file" accept=".json,application/json" class="hidden" (change)="readFile($event)" />
              {{ t('portal.tenants.licence.chooseRequest') }}
            </label>
            <sa-control
              type="textarea"
              formControlName="request"
              [rows]="3"
              [required]="true"
              [label]="t('portal.tenants.licence.fields.request')"
              [placeholder]="t('portal.tenants.licence.requestPlaceholder')"
            ></sa-control>
            @switch (requestState().kind) {
              @case ('ok') {
                @if (requestState().request; as r) {
                  <dl class="grid gap-x-6 gap-y-1 rounded-lg border border-edge bg-panel-secondary p-3 text-sm sm:grid-cols-3">
                    <div><dt class="text-xs text-ink-secondary">{{ t('portal.tenants.licence.fields.laboratory') }}</dt><dd>{{ r.laboratory.name }} (<bdi class="font-mono">{{ r.laboratory.code }}</bdi>)</dd></div>
                    <div><dt class="text-xs text-ink-secondary">{{ t('portal.tenants.licence.fields.installation') }}</dt><dd><bdi class="font-mono text-xs">{{ r.installation.slice(0, 16) }}…</bdi></dd></div>
                    <div><dt class="text-xs text-ink-secondary">{{ t('portal.tenants.licence.fields.requestedAt') }}</dt><dd>{{ r.createdAt | date: 'medium' }}</dd></div>
                  </dl>
                }
              }
              @case ('invalid') {
                <sa-alert color="error">{{ t('portal.tenants.licence.requestInvalid') }}</sa-alert>
              }
              @case ('other') {
                <sa-alert color="error">{{ t('portal.tenants.licence.requestOther', { code: requestState().request?.laboratory?.code, expected: data.code }) }}</sa-alert>
              }
            }
          </div>
          }

          <!-- The offline packages (Packages, hosting offline) and the two presets: a pick fills the terms below, which stay editable. A branch server's are its own. -->
          @if (!branch) {
          <div class="grid gap-2 sm:col-span-2" data-offline-package>
            <sa-select [formControl]="package" [label]="t('portal.tenants.licence.fields.package')" [hint]="t('portal.tenants.licence.packageHint')">
              <sa-option value="" [label]="t('portal.tenants.licence.packageCustom')"></sa-option>
              @for (p of packages(); track p.id) {
                <sa-option [value]="p.id" [label]="p.name | localized"></sa-option>
              }
            </sa-select>
            @if (chosenPackage(); as p) {
              <sa-alert color="neutral" data-package-price>{{ p.price | localized }}</sa-alert>
            }
          </div>
          }

          @if (branch) {
            <div class="grid content-end gap-1 pb-2" data-branch-edition>
              <span class="text-xs text-ink-secondary">{{ t('portal.tenants.licence.fields.edition') }}</span>
              <span class="text-sm text-ink">{{ t('portal.tenants.licence.editions.offline-branch') }}</span>
            </div>
          } @else {
            <sa-select formControlName="edition" [required]="true" [label]="t('portal.tenants.licence.fields.edition')">
              <sa-option value="offline-standalone" [label]="t('portal.tenants.licence.editions.offline-standalone')"></sa-option>
              <sa-option value="offline-host" [label]="t('portal.tenants.licence.editions.offline-host')"></sa-option>
            </sa-select>
          }
          @if (isHost() || branch) {
            <sa-control formControlName="maxDevices" type="number" [min]="1" [max]="1000" [label]="t('portal.tenants.licence.fields.maxDevices')" [hint]="t('portal.tenants.licence.noLimitHint')"></sa-control>
          } @else {
            <div></div>
          }

          @if (noEnd()) {
            <p class="self-end pb-2 text-sm text-ink-secondary">{{ t('portal.tenants.licence.noEndHint') }}</p>
          } @else {
            <sa-datepicker
              formControlName="expires"
              [range]="false"
              [required]="true"
              [label]="t('portal.tenants.licence.fields.expires')"
              [hint]="t('portal.tenants.licence.expiresHint')"
            ></sa-datepicker>
          }
          <div class="flex items-end pb-2">
            <sa-selection type="checkbox" formControlName="noEnd">{{ t('portal.tenants.licence.noEnd') }}</sa-selection>
          </div>

          <sa-select formControlName="featureSource" [required]="true" [label]="t('portal.tenants.licence.fields.features')" class="sm:col-span-2">
            <sa-option value="all" [label]="t('portal.tenants.licence.allFeatures')"></sa-option>
            @if (packageFeatures().length) {
              <sa-option value="package" [label]="t('portal.tenants.licence.packageFeatures', { n: packageFeatures().length })"></sa-option>
            }
            <sa-option value="custom" [label]="t('portal.tenants.licence.customFeatures')"></sa-option>
          </sa-select>

          @if (custom()) {
            <!-- The features ticked one by one, from the platform's catalogue — WhatsApp added to a running laboratory, say. -->
            <div class="grid gap-3 sm:col-span-2" data-feature-picker>
              <p class="text-xs text-ink-secondary">{{ t('portal.tenants.licence.customHint', { n: granted().size }) }}</p>
              @if (catalogueFailed()) {
                <sa-alert color="error">{{ t('portal.plans.catalogueFailed') }}</sa-alert>
              }
              @if (form.hasError('features')) {
                <sa-alert color="warning">{{ t('portal.tenants.licence.noFeatures') }}</sa-alert>
              }
              @for (group of pickable(); track group.group.en) {
                <section class="rounded-lg border border-edge p-3">
                  <div class="mb-2 flex items-center justify-between gap-2">
                    <h5 class="text-xs font-medium uppercase text-ink-secondary">{{ group.group | localized }}</h5>
                    <sa-btn (clicked)="toggleGroup(group, groupState(group) !== 'all')">
                      {{ groupState(group) === 'all' ? t('portal.plans.clearAll') : t('portal.plans.selectAll') }}
                    </sa-btn>
                  </div>
                  <div class="grid gap-x-4 gap-y-2 sm:grid-cols-2">
                    @for (feature of group.features; track feature.code) {
                      <sa-selection type="checkbox" size="s" [checked]="has(feature.code)" (change)="toggle(feature.code, !has(feature.code))" [attr.data-feature]="feature.code">
                        <span class="text-sm text-ink">{{ feature.name | localized }}</span>
                        <span class="ms-2 font-mono text-[10px] text-ink-secondary">{{ feature.code }}</span>
                      </sa-selection>
                    }
                  </div>
                </section>
              }
            </div>
          }

          <!-- Space Link: its own yearly subscription, never a package's (2026-12-04). The licence carries its last day; the relay closes it after. -->
          <div class="grid gap-3 rounded-lg border border-edge p-3 sm:col-span-2 sm:grid-cols-2" data-space-link>
            @if (branch) {
              <p class="text-sm text-ink sm:col-span-2" data-branch-link>{{ t('portal.tenants.branchServers.linkRequired') }}</p>
            } @else {
            <div class="flex items-center sm:col-span-2">
              <sa-selection type="checkbox" formControlName="link">{{ t('portal.tenants.licence.link') }}</sa-selection>
            </div>
            }
            @if (link()) {
              <sa-datepicker
                formControlName="linkUntil"
                [range]="false"
                [required]="true"
                [label]="t('portal.tenants.licence.fields.linkUntil')"
                [hint]="t('portal.tenants.licence.linkUntilHint')"
              ></sa-datepicker>
            } @else {
              <p class="text-sm text-ink-secondary sm:col-span-2" data-link-off>{{ t('portal.tenants.licence.linkOffHint') }}</p>
            }
            @if (legacyLink) {
              <sa-alert color="warning" class="sm:col-span-2" data-link-legacy>{{ t('portal.tenants.licence.linkLegacy') }}</sa-alert>
            }
          </div>

          <sa-control formControlName="users" type="number" [min]="1" [label]="t('portal.tenants.licence.fields.users')" [hint]="t('portal.tenants.licence.noLimitHint')"></sa-control>
          @if (branch) {
            <div></div>
          } @else {
            <sa-control formControlName="branches" type="number" [min]="1" [label]="t('portal.tenants.licence.fields.branches')" [hint]="t('portal.tenants.branchServers.branchesHint')"></sa-control>
          }
          <sa-control formControlName="graceDays" type="number" [min]="0" [max]="90" [required]="true" [label]="t('portal.tenants.licence.fields.graceDays')" [hint]="t('portal.tenants.licence.graceHint')"></sa-control>
          <sa-control formControlName="note" [label]="t('portal.tenants.licence.fields.note')" [hint]="t('portal.tenants.licence.noteHint')"></sa-control>

          @if (data.defaults.fromPackage) {
            <p class="text-xs text-ink-secondary sm:col-span-2">{{ t('portal.tenants.licence.fromPackage') }}</p>
          }
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<null, IssuedLicence | CreatedActivation>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const data = inject<IssueLicenceData>(DIALOG_DATA);
        const start = startingTerms(data);
        const group = fb.group({
          // Only an issue takes a request: a key's server sends its own online, and a re-issue's server is known.
          request: fb.control('', data.mode === 'activation' || data.mode === 'reissue' ? [] : [Validators.required, requestFor(data.tenantId)]),
          edition: fb.control<LicenceEdition>(start.edition, Validators.required),
          maxDevices: fb.control<number | null>(start.maxDevices, [Validators.min(1), Validators.max(1000)]),
          expires: fb.control<string>(start.expires, Validators.required),
          noEnd: fb.control(start.noEnd),
          featureSource: fb.control<FeatureSource>(start.featureSource),
          features: fb.control<string[]>(start.features),
          link: fb.control(start.link),
          linkUntil: fb.control<string>(start.linkUntil, Validators.required),
          users: fb.control<number | null>(start.users, Validators.min(1)),
          branches: fb.control<number | null>(start.branches, Validators.min(1)),
          graceDays: fb.control<number>(start.graceDays, [Validators.required, Validators.min(0), Validators.max(90)]),
          note: fb.control('', Validators.maxLength(500)),
        }, { validators: someFeatures });
        // A licence with no end date: the date leaves the form's validity from the start.
        if (start.noEnd) group.controls.expires.disable({ emitEvent: false });
        // Space Link off: its day leaves the form's validity the same way.
        if (!start.link) group.controls.linkUntil.disable({ emitEvent: false });
        return group;
      },
      // Built in `submit`, which the store runs in an injection context (`toPayload` is not).
      submit: (value) => {
        const { tenantId, defaults, mode, current } = inject<IssueLicenceData>(DIALOG_DATA);
        const v = value as Record<string, unknown>;
        const branch = v['edition'] === BRANCH_EDITION;
        // A LAN host, and a branch server for the PCs of its place, may pair PCs.
        const host = v['edition'] === 'offline-host' || branch;
        const source = v['featureSource'] as FeatureSource;
        const terms: CreateActivationPayload = {
          edition: v['edition'] as LicenceEdition,
          expires: v['noEnd'] ? null : String(v['expires']).slice(0, 10),
          features:
            source === 'package' && Array.isArray(defaults.features)
              ? defaults.features
              : source === 'custom'
                ? [...((v['features'] as string[] | undefined) ?? [])].sort()
                : 'all',
          // Always sent: null is "not included", whatever the features say (the server leaves it out of them).
          linkUntil: v['link'] || branch ? String(v['linkUntil']).slice(0, 10) : null,
          ...(host && count(v['maxDevices']) !== undefined ? { maxDevices: count(v['maxDevices']) } : {}),
          ...(count(v['users']) !== undefined ? { users: count(v['users']) } : {}),
          ...(!branch && count(v['branches']) !== undefined ? { branches: count(v['branches']) } : {}),
          graceDays: count(v['graceDays']) ?? 14,
          ...(String(v['note'] ?? '').trim() ? { note: String(v['note']).trim() } : {}),
        };
        const api = inject(TenantsApi);
        if (mode === 'activation') return api.createActivation(tenantId, terms);
        // The server this licence was shown for, by name: not whichever is newest when it arrives.
        if (mode === 'reissue') return api.reissueLicence(tenantId, { ...terms, ...(current ? { installation: current.installation } : {}) });
        const payload: IssueLicencePayload = { request: parseActivationRequest(String(v['request'])) as ActivationRequestFile, ...terms };
        return api.issueLicence(tenantId, payload);
      },
      // No toast here: the panel says what was done — a licence saved, or a key to copy.
      embedded: true,
    }),
  ],
})
export class IssueLicenceModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, IssuedLicence | CreatedActivation>;
  protected readonly form = this.store.form;
  protected readonly data = inject<IssueLicenceData>(DIALOG_DATA);
  protected readonly activation = this.data.mode === 'activation';
  protected readonly reissue = this.data.mode === 'reissue';
  /** A branch server's licence or key (D40) — asked for, or the licence being changed is one. */
  protected readonly branch = !!this.data.branch || this.data.current?.edition === BRANCH_EDITION;
  protected readonly title = this.activation
    ? 'portal.tenants.activation.createTitle'
    : this.reissue
      ? 'portal.tenants.licence.reissueTitle'
      : 'portal.tenants.licence.issueTitle';
  private readonly destroyRef = inject(DestroyRef);
  private readonly plans = inject(PlansApi);

  private readonly value = toSignal(this.form.valueChanges.pipe(startWith(this.form.getRawValue())), { initialValue: this.form.getRawValue() });
  protected readonly isHost = computed(() => this.value()['edition'] === 'offline-host');
  protected readonly noEnd = computed(() => !!this.value()['noEnd']);
  protected readonly packageFeatures = computed(() => (Array.isArray(this.data.defaults.features) ? this.data.defaults.features : []));
  protected readonly custom = computed(() => this.value()['featureSource'] === 'custom');
  protected readonly link = computed(() => !!this.value()['link']);
  /** The licence being changed has Space Link with no end of its own (issued before it was a subscription). */
  protected readonly legacyLink = startingLink(this.data).legacyLink;

  /**
   * The offline packages, then the trial and the re-issue without the yearly plan;
   * and the one picked (none: the terms as they are, chosen by hand). The
   * presets are here at once; the packages when `GET /plans` answers.
   */
  protected readonly packages = signal<readonly OfflinePackage[]>(LICENCE_PRESETS);
  protected readonly package = new FormControl('', { nonNullable: true });
  protected readonly chosenPackage = signal<OfflinePackage | null>(null);
  /** The note a package wrote, so the next pick replaces it rather than what the operator typed. */
  private packageNote = '';

  /** The platform's feature catalogue, for ticking features one by one — loaded once, the first time it is needed. */
  protected readonly catalogue = signal<readonly FeatureGroup[]>([]);
  protected readonly catalogueFailed = signal(false);
  /** The catalogue to tick from: without Space Link, which has its own box and day below. */
  protected readonly pickable = computed(() =>
    this.catalogue()
      .map((group) => ({ ...group, features: group.features.filter((feature) => feature.code !== SPACE_LINK) }))
      .filter((group) => group.features.length > 0),
  );
  private catalogueAsked = false;
  /** The ticked codes, from the form control. */
  protected readonly granted = computed(() => new Set((this.value()['features'] as string[] | undefined) ?? []));

  /** What the request field holds, in words — beside the field, since its validator speaks only in keys. */
  protected readonly requestState = computed(() => {
    const text = String(this.value()['request'] ?? '').trim();
    if (!text) return { kind: 'empty' as const, request: null };
    const request = parseActivationRequest(text);
    if (!request) return { kind: 'invalid' as const, request: null };
    return { kind: request.laboratory.id === this.data.tenantId ? ('ok' as const) : ('other' as const), request };
  });

  constructor() {
    // The catalogue is fetched the first time the list is to be ticked (at once, for a re-issue of a list).
    if (this.custom()) this.loadCatalogue();
    this.form.controls['featureSource'].valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((source) => source === 'custom' && this.loadCatalogue());
    this.package.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((id) => this.applyPackage(id));
    this.plans
      .offlinePackages(countryOf(this.data.country))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (plans) => this.packages.set([...plans.map(packageFromPlan), ...LICENCE_PRESETS]),
        // Without them the form still issues: the terms are typed by hand, as before there were packages.
        error: () => undefined,
      });
    this.form.controls['link'].valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((on) => {
      const until = this.form.controls['linkUntil'];
      if (on) until.enable({ emitEvent: false });
      else until.disable({ emitEvent: false });
      until.updateValueAndValidity();
    });
    // "No end date" takes the date out of the form's validity, and puts it back.
    this.form.controls['noEnd'].valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((noEnd) => {
      const expires = this.form.controls['expires'];
      if (noEnd) expires.disable({ emitEvent: false });
      else expires.enable({ emitEvent: false });
      expires.updateValueAndValidity();
    });
  }

  private loadCatalogue(): void {
    if (this.catalogueAsked) return;
    this.catalogueAsked = true;
    this.plans
      .featureCatalogue()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (catalogue) => this.catalogue.set(catalogue),
        error: () => this.catalogueFailed.set(true),
      });
  }

  /** A package's terms, into the form: the edition, the PCs, the end, the features — and its name as the note. */
  private applyPackage(id: string): void {
    const p = this.packages().find((candidate) => candidate.id === id) ?? null;
    this.chosenPackage.set(p);
    if (!p) return;
    const c = this.form.controls;
    if (p.edition) c['edition'].setValue(p.edition);
    if (p.maxDevices !== undefined) c['maxDevices'].setValue(p.maxDevices);
    if (p.noEnd !== undefined) c['noEnd'].setValue(p.noEnd);
    if (p.days) c['expires'].setValue(daysAhead(p.days));
    if (p.users !== undefined) c['users'].setValue(p.users);
    if (p.branches !== undefined) c['branches'].setValue(p.branches);
    // Every package is every feature — WhatsApp too, never a subscription; Space Link has its own box below.
    c['featureSource'].setValue('all');
    if (p.withoutSpaceLink) c['link'].setValue(false);
    const note = String(c['note'].value ?? '').trim();
    if (!note || note === this.packageNote) {
      c['note'].setValue(p.name.ar);
      this.packageNote = p.name.ar;
    }
    this.form.markAsDirty();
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
    return owned === 0 ? 'none' : owned === group.features.length ? 'all' : 'some';
  }

  private commit(codes: Set<string>): void {
    const control = this.form.controls['features'];
    control.setValue([...codes]);
    control.markAsDirty();
  }

  /** The request file, read into the field: the field is what is sent, so a pasted request works the same. */
  protected readFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    void file.text().then((text) => {
      const control = this.form.controls['request'];
      control.setValue(text.trim());
      control.markAsTouched();
      input.value = '';
    });
  }
}
