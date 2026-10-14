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
import { Alert, SaControl, Selection, StatusChanger } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { PartnersApi } from '../data-access/purchasing.api';
import { PartnerPayload, PartnerRow } from '../data-access/purchasing.models';

interface PartnerModalData {
  value: string;
}

function num(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Create or edit a partner.
 *
 * ## The two role flags lead the form
 *
 * They decide what the record is FOR, and everything below them is the same
 * either way — so they sit at the top rather than buried among the contact
 * fields. Both can be ticked, which is the normal case in this trade.
 *
 * A partner with **neither** is refused by the server
 * (`partnerRoleRequired`), so the save bar is blocked until one is ticked: an
 * error the form can see coming should not need a round trip.
 *
 * ## `name` is one input, not two
 *
 * A plain string, not a `LocalizedText` — a company has one name, the one on its
 * commercial register. The same call as an employee's name.
 *
 * ## `creditLimit` is recorded, not enforced
 *
 * The hint says so. Enforcing it needs a receivable balance, which arrives with
 * sales in phase 7, and presenting it as "available credit" now would imply a
 * check that does not exist — worse than no check at all, because somebody would
 * rely on it.
 */
@Component({
  selector: 'app-partner-form-modal',
  templateUrl: './partner-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Selection,
    Alert,
    StatusChanger,
  ],
  providers: [
    provideFormStore<PartnerRow | null, PartnerRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.control('', Validators.required),
          // No `Validators.required` on either: the rule is about the PAIR, and
          // a required flag would report the error against one checkbox as
          // though the other did not exist. The service checks the pair and the
          // component blocks the save bar.
          isSupplier: fb.control(false),
          isCustomer: fb.control(false),
          taxNumber: fb.control(''),
          commercialRegister: fb.control(''),
          contactPerson: fb.control(''),
          phone: fb.control(''),
          email: fb.control(''),
          address: fb.control(''),
          city: fb.control(''),
          paymentTermDays: fb.control<number | null>(null),
          creditLimit: fb.control<number | null>(null),
          notes: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<PartnerModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(PartnersApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              isSupplier: row.isSupplier,
              isCustomer: row.isCustomer,
              taxNumber: row.taxNumber ?? '',
              commercialRegister: row.commercialRegister ?? '',
              contactPerson: row.contactPerson ?? '',
              phone: row.phone ?? '',
              email: row.email ?? '',
              address: row.address ?? '',
              city: row.city ?? '',
              paymentTermDays: row.paymentTermDays ?? null,
              creditLimit: row.creditLimit ?? null,
              notes: row.notes ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: '',
              // Neither defaulted to true: defaulting would silently decide what
              // a company is.
              isSupplier: false,
              isCustomer: false,
              taxNumber: '',
              commercialRegister: '',
              contactPerson: '',
              phone: '',
              email: '',
              address: '',
              city: '',
              paymentTermDays: null,
              creditLimit: null,
              notes: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(PartnersApi);

        const body: PartnerPayload = {
          name: String(v.name ?? '').trim(),
          isSupplier: Boolean(v.isSupplier),
          isCustomer: Boolean(v.isCustomer),
          // `''` clears the field; `undefined` would read as "leave unchanged".
          taxNumber: String(v.taxNumber ?? '').trim(),
          commercialRegister: String(v.commercialRegister ?? '').trim(),
          contactPerson: String(v.contactPerson ?? '').trim(),
          phone: String(v.phone ?? '').trim(),
          email: String(v.email ?? '').trim(),
          address: String(v.address ?? '').trim(),
          city: String(v.city ?? '').trim(),
          paymentTermDays: num(v.paymentTermDays) ?? null,
          creditLimit: num(v.creditLimit) ?? null,
          notes: String(v.notes ?? '').trim(),
          isActive: Boolean(v.isActive),
        };

        const code = String(v.code ?? '').trim().toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.partners.saved',
      embedded: true,
    }),
  ],
})
export class PartnerFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    PartnerRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<PartnerModalData>(DIALOG_DATA).value === 'new';

  private readonly destroyRef = inject(DestroyRef);

  /** Mirrors of the two flags; a FormControl is not a signal. */
  private readonly supplier = signal(false);
  private readonly customer = signal(false);

  /**
   * A partner needs at least one role.
   *
   * Shown as an alert rather than a field error, because it is a rule about the
   * pair — attaching it to one checkbox would read as though that one were
   * required, which it is not.
   */
  protected readonly missingRole = computed(
    () => !this.supplier() && !this.customer(),
  );

  constructor() {
    const sync = () => {
      this.supplier.set(Boolean(this.form.get('isSupplier')?.value));
      this.customer.set(Boolean(this.form.get('isCustomer')?.value));
    };

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(sync);
    sync();
  }
}
