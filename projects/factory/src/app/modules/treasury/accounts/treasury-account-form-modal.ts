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
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { AccountsApi } from '../../accounting/data-access/accounting.api';
import { AccountLookup } from '../../accounting/data-access/accounting.models';
import { CurrenciesApi } from '../../accounting/data-access/currency.api';
import { CurrencyRow } from '../../accounting/data-access/currency.models';
import { TreasuryAccountsApi } from '../data-access/treasury.api';
import {
  TreasuryAccountPayload,
  TreasuryAccountRow,
  TreasuryAccountType,
} from '../data-access/treasury.models';

interface AccountModalData {
  value: string;
}

/**
 * Create or edit a cashbox or a bank account.
 *
 * ## The account picker is SCOPED to ASSETS, and that is the point of the form
 *
 * Only leaf, active **asset** accounts are offered. Cash booked to a liability
 * or an equity account *balances perfectly*: the record saves, every voucher
 * against it is accepted, the trial balance's columns match, and the balance
 * sheet reports the factory's cash as a debt with nothing anywhere saying so.
 * The server refuses it (`treasuryAccountNotAsset`); this picker makes sure
 * nobody is offered the choice.
 *
 * The scope is applied here rather than through `<sa-select api="accounts">`,
 * because that component concatenates its extra filter into a URL that already
 * carries `?search=` — so a scope passed that way breaks the moment somebody
 * types. `/accounts/lookup` already drops group headings and retired accounts
 * server-side; the TYPE is the half that has to be filtered here.
 *
 * ## `treasuryType` decides which half of the form is shown
 *
 * A bank has a number, a branch, an IBAN; a till has a place and somebody
 * answerable for it. **The server enforces neither** — a cashbox with an IBAN
 * is untidy rather than wrong, and refusing it would refuse a mobile-wallet
 * float that is genuinely both. So this hides the half that does not apply
 * rather than validating it away.
 *
 * ## The opening balance is NOT a balance
 *
 * It is a statement about one day, posted once and never touched again.
 * Everything after it comes from vouchers — nothing in this module stores a
 * running figure. The label and the hint both say so, because a field called
 * "balance" on a form is exactly how somebody comes to believe the record keeps
 * one.
 */
@Component({
  selector: 'app-treasury-account-form-modal',
  templateUrl: './treasury-account-form-modal.html',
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
    Datepicker,
    Alert,
    StatusChanger,
  ],
  providers: [
    provideFormStore<TreasuryAccountRow | null, TreasuryAccountRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          // A nested group with its own `formGroupName` in the template: a
          // dotted `formControlName="name.ar"` compiles and then throws while
          // rendering, which kills the whole modal.
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          treasuryType: fb.control<TreasuryAccountType>(
            'cashbox',
            Validators.required,
          ),
          accountId: fb.control<ObjectId | null>(null, Validators.required),
          currencyCode: fb.control(''),
          openingBalance: fb.control<number | null>(null),
          openingDate: fb.control(''),

          bankName: fb.control(''),
          branch: fb.control(''),
          accountNumber: fb.control(''),
          iban: fb.control(''),
          swift: fb.control(''),

          custodianId: fb.control<ObjectId | null>(null),
          location: fb.control(''),

          isActive: fb.control(true),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<AccountModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(TreasuryAccountsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              treasuryType: row.treasuryType,
              accountId: String(row.accountId),
              currencyCode: row.currencyCode ?? '',
              openingBalance: row.openingBalance ?? null,
              openingDate: row.openingDate
                ? String(row.openingDate).slice(0, 10)
                : '',
              bankName: row.bankName ?? '',
              branch: row.branch ?? '',
              accountNumber: row.accountNumber ?? '',
              iban: row.iban ?? '',
              swift: row.swift ?? '',
              custodianId: row.custodianId ? String(row.custodianId) : null,
              location: row.location ?? '',
              isActive: row.isActive,
              notes: row.notes ?? '',
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              treasuryType: 'cashbox' as TreasuryAccountType,
              accountId: null,
              currencyCode: '',
              openingBalance: null,
              openingDate: '',
              bankName: '',
              branch: '',
              accountNumber: '',
              iban: '',
              swift: '',
              custodianId: null,
              location: '',
              isActive: true,
              notes: '',
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(TreasuryAccountsApi);
        const isBank = v.treasuryType === 'bank';
        const text = (raw: unknown) => String(raw ?? '').trim() || undefined;

        const body: TreasuryAccountPayload = {
          name: v.name,
          treasuryType: v.treasuryType,
          accountId: v.accountId,
          // An empty string is "the base currency", not a currency code — the
          // server reads absence for that, and would take '' as a real value.
          currencyCode: text(v.currencyCode)?.toUpperCase(),
          openingBalance: Number(v.openingBalance) || 0,
          openingDate: v.openingDate || undefined,

          /*
           * Only the half that applies is sent.
           *
           * Not because the server minds — it does not — but because a till
           * carrying a stale IBAN from a mis-set type reads as a bank account
           * on every screen that shows the bank half, and nothing would ever
           * flag it.
           */
          ...(isBank
            ? {
                bankName: text(v.bankName),
                branch: text(v.branch),
                accountNumber: text(v.accountNumber),
                iban: text(v.iban)?.toUpperCase(),
                swift: text(v.swift),
              }
            : {
                custodianId: v.custodianId || undefined,
                location: text(v.location),
              }),

          isActive: Boolean(v.isActive),
          notes: text(v.notes),
        };

        const code = String(v.code ?? '').trim().toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.treasuryAccounts.saved',
      embedded: true,
    }),
  ],
})
export class TreasuryAccountFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    TreasuryAccountRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew =
    inject<AccountModalData>(DIALOG_DATA).value === 'new';

  private readonly accountsApi = inject(AccountsApi);
  private readonly currenciesApi = inject(CurrenciesApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  private readonly accounts = signal<AccountLookup[]>([]);
  protected readonly currencies = signal<CurrencyRow[]>([]);

  /**
   * Which half of the form to show.
   *
   * A `FormControl` is not a signal, so this is fed from `valueChanges` rather
   * than read inside a `computed` — a `computed` over the control evaluates
   * once and never again, and the form would keep showing the cashbox half
   * after somebody picked *bank*.
   */
  private readonly treasuryType = signal<TreasuryAccountType>('cashbox');
  protected readonly isBank = computed(() => this.treasuryType() === 'bank');

  /**
   * Asset accounts only.
   *
   * `/accounts/lookup` already drops group headings and retired accounts, so
   * the type is the only scope left — and it is the one that matters: cash on a
   * liability account is the mistake that still balances.
   */
  protected readonly assetAccounts = computed(() =>
    this.accounts().filter((row) => row.type === 'asset'),
  );

  /**
   * A chart with no asset accounts at all.
   *
   * Worth saying out loud rather than showing an empty picker, which reads as
   * "still loading" — the treasury cannot be mapped until somebody adds the
   * 1xxx branch to the chart of accounts.
   */
  protected readonly noAssetAccounts = computed(
    () => this.accounts().length > 0 && this.assetAccounts().length === 0,
  );

  constructor() {
    this.accountsApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.accounts.set(rows));

    this.currenciesApi
      .list({ limit: 100 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((page) => this.currencies.set(page.items));

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncType());

    // Seeded on load as well as on change: an edit form opens with the record
    // already patched in, and a mirror fed only by `valueChanges` would show a
    // bank account's cashbox half until somebody touched a field.
    effect(() => {
      if (this.store.status() !== 'loaded') return;
      this.syncType();
    });

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }

  private syncType(): void {
    const value = (this.form.getRawValue() as { treasuryType?: TreasuryAccountType })
      .treasuryType;
    this.treasuryType.set(value ?? 'cashbox');
  }
}
