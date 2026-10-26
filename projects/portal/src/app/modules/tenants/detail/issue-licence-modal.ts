import { DIALOG_DATA } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { startWith } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select, Selection } from '@space/ui';

import { ObjectId } from '../../../core/models/admin.models';
import { TenantsApi } from '../data-access/tenants.api';
import {
  ActivationRequestFile,
  CreateActivationPayload,
  CreatedActivation,
  IssueLicencePayload,
  IssuedLicence,
  LicenceDefaults,
  LicenceEdition,
} from '../data-access/tenants.models';

export interface IssueLicenceData {
  tenantId: ObjectId;
  code: string;
  defaults: LicenceDefaults;
  /**
   * `activation`: the same terms for an activation key instead — no request:
   * the laboratory's server sends its own, online, when it activates.
   */
  mode?: 'licence' | 'activation';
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
 */
@Component({
  selector: 'app-issue-licence-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl, Select, Option, Datepicker, Selection, Alert, DatePipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t(activation ? 'portal.tenants.activation.createTitle' : 'portal.tenants.licence.issueTitle')" size="lg" variant="top">
        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          @if (activation) {
            <p class="text-sm text-ink-secondary sm:col-span-2">{{ t('portal.tenants.activation.createHint') }}</p>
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

          <sa-select formControlName="edition" [required]="true" [label]="t('portal.tenants.licence.fields.edition')">
            <sa-option value="offline-standalone" [label]="t('portal.tenants.licence.editions.offline-standalone')"></sa-option>
            <sa-option value="offline-host" [label]="t('portal.tenants.licence.editions.offline-host')"></sa-option>
          </sa-select>
          @if (isHost()) {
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
          </sa-select>

          <sa-control formControlName="users" type="number" [min]="1" [label]="t('portal.tenants.licence.fields.users')" [hint]="t('portal.tenants.licence.noLimitHint')"></sa-control>
          <sa-control formControlName="branches" type="number" [min]="1" [label]="t('portal.tenants.licence.fields.branches')" [hint]="t('portal.tenants.licence.noLimitHint')"></sa-control>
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
        const { tenantId, defaults, mode } = inject<IssueLicenceData>(DIALOG_DATA);
        return fb.group({
          // An activation key asks for no request: the laboratory's server sends its own, online.
          request: fb.control('', mode === 'activation' ? [] : [Validators.required, requestFor(tenantId)]),
          edition: fb.control<LicenceEdition>('offline-standalone', Validators.required),
          maxDevices: fb.control<number | null>(null, [Validators.min(1), Validators.max(1000)]),
          expires: fb.control<string>(defaults.expires, Validators.required),
          noEnd: fb.control(false),
          featureSource: fb.control<'all' | 'package'>(defaults.fromPackage && Array.isArray(defaults.features) && defaults.features.length ? 'package' : 'all'),
          users: fb.control<number | null>(defaults.users ?? null, Validators.min(1)),
          branches: fb.control<number | null>(defaults.branches ?? null, Validators.min(1)),
          graceDays: fb.control<number>(14, [Validators.required, Validators.min(0), Validators.max(90)]),
          note: fb.control('', Validators.maxLength(500)),
        });
      },
      // Built in `submit`, which the store runs in an injection context (`toPayload` is not).
      submit: (value) => {
        const { tenantId, defaults, mode } = inject<IssueLicenceData>(DIALOG_DATA);
        const v = value as Record<string, unknown>;
        const host = v['edition'] === 'offline-host';
        const terms: CreateActivationPayload = {
          edition: v['edition'] as LicenceEdition,
          expires: v['noEnd'] ? null : String(v['expires']).slice(0, 10),
          features: v['featureSource'] === 'package' && Array.isArray(defaults.features) ? defaults.features : 'all',
          ...(host && count(v['maxDevices']) !== undefined ? { maxDevices: count(v['maxDevices']) } : {}),
          ...(count(v['users']) !== undefined ? { users: count(v['users']) } : {}),
          ...(count(v['branches']) !== undefined ? { branches: count(v['branches']) } : {}),
          graceDays: count(v['graceDays']) ?? 14,
          ...(String(v['note'] ?? '').trim() ? { note: String(v['note']).trim() } : {}),
        };
        const api = inject(TenantsApi);
        if (mode === 'activation') return api.createActivation(tenantId, terms);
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
  private readonly destroyRef = inject(DestroyRef);

  private readonly value = toSignal(this.form.valueChanges.pipe(startWith(this.form.getRawValue())), { initialValue: this.form.getRawValue() });
  protected readonly isHost = computed(() => this.value()['edition'] === 'offline-host');
  protected readonly noEnd = computed(() => !!this.value()['noEnd']);
  protected readonly packageFeatures = computed(() => (Array.isArray(this.data.defaults.features) ? this.data.defaults.features : []));

  /** What the request field holds, in words — beside the field, since its validator speaks only in keys. */
  protected readonly requestState = computed(() => {
    const text = String(this.value()['request'] ?? '').trim();
    if (!text) return { kind: 'empty' as const, request: null };
    const request = parseActivationRequest(text);
    if (!request) return { kind: 'invalid' as const, request: null };
    return { kind: request.laboratory.id === this.data.tenantId ? ('ok' as const) : ('other' as const), request };
  });

  constructor() {
    // "No end date" takes the date out of the form's validity, and puts it back.
    this.form.controls['noEnd'].valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((noEnd) => {
      const expires = this.form.controls['expires'];
      if (noEnd) expires.disable({ emitEvent: false });
      else expires.enable({ emitEvent: false });
      expires.updateValueAndValidity();
    });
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
