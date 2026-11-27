import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import {
  DisplayWith,
  Form,
  FormFieldRegisterDirective,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/admin.models';
import { COUNTRY_CODES, CountryCode, countryOf, sellsOnline } from '../../../core/models/countries';
import { ChoiceChips } from '../../../shared/choice-chips/choice-chips';
import { TenantsApi } from '../data-access/tenants.api';
import { ProvisionResult, TENANT_TYPES, TenantRow, TenantType } from '../data-access/tenants.models';

/** `new` (provision, with its owner), `reserve` (for an offline server: no owner), or a tenant's id. */
interface TenantModalData {
  value: string;
}

/** The form value, spelled out so `submit` does not have to guess. */
interface TenantFormValue {
  id: ObjectId | null;
  name: LocalizedText;
  code: string;
  type: TenantType;
  country: CountryCode;
  phone: string;
  email: string;
  address: string;
  ownerUsername: string;
  ownerPassword: string;
  ownerName: LocalizedText;
}

/**
 * Create or edit a tenant.
 *
 * CREATE goes through `POST /tenants/provision`, which writes the tenant, its
 * owner role and its owner user in one transaction — so the owner block is part
 * of this form and is required. The bare `POST /tenants` is deliberately not
 * offered: it produces a lab with no users, and the admin API has no endpoint to
 * add one afterwards.
 *
 * EDIT cannot touch `code`. It is the tenant's login identifier, and the API
 * rejects it — changing it would lock out every user of that customer's staff.
 * `type` is not in that company: a customer entered as the wrong kind is a
 * correction, so it stays editable.
 */
@Component({
  selector: 'app-tenant-form-modal',
  templateUrl: './tenant-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    FormFieldRegisterDirective,
    SaControl,
    Select,
    Option,
    Alert,
    ChoiceChips,
  ],
  providers: [
    provideFormStore<TenantRow | null, TenantRow | ProvisionResult>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const isNew = inject<TenantModalData>(DIALOG_DATA).value === 'new';

        // The owner block only exists on create — provisioning is the only
        // endpoint that accepts it. A reservation has none: its users come
        // with the laboratory when it moves online.
        const ownerValidators = isNew ? [Validators.required] : [];

        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          code: fb.control('', [
            Validators.required,
            // Mirrors the server's `^[a-z0-9-]+$`; typed uppercase is lowered
            // on submit, the way the API would.
            Validators.pattern(/^[A-Za-z0-9-]+$/),
          ]),
          // A fixed list, so literal options rather than a server-fed select.
          type: fb.control<TenantType>('lab', Validators.required),
          // Which packages it is offered, in which money (`core/models/countries.ts`).
          country: fb.control<CountryCode>('EG', Validators.required),
          // Not edited: read so an online customer is never offered a country we may not host.
          hosting: fb.control<string>(''),
          phone: fb.control(''),
          email: fb.control('', Validators.email),
          address: fb.control(''),
          ownerUsername: fb.control('', [...ownerValidators, Validators.minLength(3)]),
          ownerPassword: fb.control('', [...ownerValidators, Validators.minLength(8)]),
          ownerName: fb.group({
            ar: fb.control('', ownerValidators),
            en: fb.control('', ownerValidators),
          }),
          isSystem: fb.control(false),
        });
      },
      load: () => {
        const { value } = inject<TenantModalData>(DIALOG_DATA);
        return value === 'new' || value === 'reserve' ? of(null) : inject(TenantsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              code: row.code,
              type: row.type ?? 'lab',
              country: countryOf(row.country),
              hosting: row.hosting ?? '',
              phone: row.phone ?? '',
              email: row.email ?? '',
              address: row.address ?? '',
              ownerUsername: '',
              ownerPassword: '',
              ownerName: { ar: '', en: '' },
              isSystem: !!row.isSystem,
            }
          : {
              id: null,
              name: { ar: '', en: '' },
              code: '',
              type: 'lab',
              country: 'EG',
              hosting: '',
              phone: '',
              email: '',
              address: '',
              ownerUsername: '',
              ownerPassword: '',
              ownerName: { ar: '', en: '' },
              isSystem: false,
            },
      submit: (value) => {
        const v = value as unknown as TenantFormValue;
        const api = inject(TenantsApi);

        // Empty optional strings are dropped rather than sent as "": the server
        // would store the empty value and the field would read as "set to blank".
        const optional = {
          ...(v.phone ? { phone: v.phone } : {}),
          ...(v.email ? { email: v.email } : {}),
          ...(v.address ? { address: v.address } : {}),
        };

        if (v.id) {
          // The kind IS editable, unlike the code: a customer entered as the
          // wrong kind is a correction.
          return api.update(v.id, { name: v.name, type: v.type, country: v.country, ...optional });
        }

        if (inject<TenantModalData>(DIALOG_DATA).value === 'reserve') {
          return api.reserve({ name: v.name, code: v.code.trim().toLowerCase(), type: v.type, country: v.country, ...optional });
        }

        return api.provision({
          name: v.name,
          code: v.code.trim().toLowerCase(),
          type: v.type,
          country: v.country,
          ...optional,
          owner: {
            username: v.ownerUsername.trim().toLowerCase(),
            password: v.ownerPassword,
            name: v.ownerName,
          },
        });
      },
      successToastKey: 'portal.tenants.saved',
      embedded: true,
    }),
  ],
})
export class TenantFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<TenantRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<TenantModalData>(DIALOG_DATA).value === 'new';
  /** A laboratory that will run on its own server: the code is chosen here, there is no owner. */
  protected readonly isReserve = inject<TenantModalData>(DIALOG_DATA).value === 'reserve';
  protected readonly types = TENANT_TYPES;

  /**
   * The countries this customer may be in. One on OUR servers (provisioned, or online already) never
   * in a country whose health data may not leave it — Qatar's is reserved for its own server.
   */
  private readonly hostedHere = signal(!this.isReserve);
  protected readonly countries = computed(() => (this.hostedHere() ? COUNTRY_CODES.filter(sellsOnline) : COUNTRY_CODES));

  /** System tenants are locked server-side; the modal renders them read-only. */
  private readonly locked = signal(false);
  protected readonly editable = computed(() => !this.locked());

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /** Never surface the typed password in the change-stack popover. */
  protected readonly passwordDisplay: DisplayWith = (value) => (value ? '••••••' : '—');

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      // A truthy result tells the list behind this modal a save landed.
      .subscribe(() => this.dialogRef.close(true));

    effect(() => {
      if (this.store.status() !== 'loaded') return;
      this.hostedHere.set(!this.isReserve && this.form.getRawValue()['hosting'] !== 'offline');
    });

    // Once the record is in, a system tenant locks the whole form — the server
    // rejects the write anyway, so this only saves the round trip.
    effect(() => {
      if (this.store.status() !== 'loaded') return;
      if (!this.form.getRawValue()['isSystem'] || this.locked()) return;
      this.locked.set(true);
      this.form.disable();
    });
  }
}
