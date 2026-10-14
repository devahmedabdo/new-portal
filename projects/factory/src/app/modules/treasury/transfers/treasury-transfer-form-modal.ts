import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select } from '@space/ui';
import { of } from 'rxjs';

import { ObjectId } from '../../../core/models/erp.models';
import { AccountsApi } from '../../accounting/data-access/accounting.api';
import { AccountLookup } from '../../accounting/data-access/accounting.models';
import { TransfersApi, TreasuryAccountsApi } from '../data-access/treasury.api';
import {
  amountLeaving,
  noTargetReason,
  TransferPayload,
  TransferRow,
  transferTargets,
  TreasuryAccountLookup,
} from '../data-access/treasury.models';


const today = () => new Date().toISOString().slice(0, 10);

/**
 * Key a treasury transfer.
 *
 * ## Create only, and deliberately small
 *
 * From, to, how much, when — what somebody fills in while holding the cheque
 * book. Everything else about a transfer is *reading* it: what it cost, whether
 * it reached the books, which document reversed which. That is the details
 * page, and it is where *Post* and *Reverse* live. A draft moves no money, so
 * this dialog commits nothing.
 *
 * ## The destination picker is SCOPED, and that is the whole form
 *
 * Two refusals the server makes, applied here so the choice is never offered:
 *
 * - **the same account on both sides** (`transferSameAccount`) moves nothing
 *   and posts a debit and a credit to one account, which balances and means
 *   nothing;
 * - **two different currencies** (`transferCurrencyMismatch`) is a CONVERSION,
 *   which needs a rate and books a gain or a loss. Accepting it would silently
 *   value a dollar at one pound and leave both balances wrong in opposite
 *   directions.
 *
 * Both are rules about the RELATIONSHIP between two ids, so neither is a field
 * validator: they need the other account's record. The picker reads
 * `/treasury-accounts/lookup`, whose rows carry `currencyCode` because the
 * repository declares it a `meta_field` — a plain label could not express it.
 *
 * **When the scope empties the picker, the form says why.** "No options" reads
 * as "still loading" and leaves somebody hunting for a document this ERP does
 * not have.
 *
 * ## The fee is not part of the amount, and the form shows both figures
 *
 * What leaves the source is `amount + fee`; what arrives is `amount`. Folding
 * the charge in makes both ends wrong and hides a real cost — and it still
 * balances, which is what makes it the version that survives review. So the
 * dialog states what will actually leave, live, beside what will arrive.
 */
@Component({
  selector: 'app-treasury-transfer-form-modal',
  templateUrl: './treasury-transfer-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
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
  ],
  providers: [
    provideFormStore<TransferRow | null, TransferRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          transferDate: fb.control(today(), Validators.required),
          fromTreasuryAccountId: fb.control<ObjectId | null>(
            null,
            Validators.required,
          ),
          toTreasuryAccountId: fb.control<ObjectId | null>(
            null,
            Validators.required,
          ),
          amount: fb.control<number | null>(null, [
            Validators.required,
            Validators.min(0.01),
          ]),
          feeAmount: fb.control<number | null>(null),
          feeAccountId: fb.control<ObjectId | null>(null),
          instrumentNo: fb.control(''),
          reference: fb.control(''),
          notes: fb.control(''),
        });
      },
      // Create only — nothing to load. `of(null)` keeps the store's status
      // machine intact rather than leaving it pending for ever.
      load: () => of(null),
      toForm: () => ({
        transferDate: today(),
        fromTreasuryAccountId: null,
        toTreasuryAccountId: null,
        amount: null,
        feeAmount: null,
        feeAccountId: null,
        instrumentNo: '',
        reference: '',
        notes: '',
      }),
      submit: (value) => {
        const v = value as any;
        const text = (raw: unknown) => String(raw ?? '').trim() || undefined;

        const body: TransferPayload = {
          transferDate: v.transferDate,
          fromTreasuryAccountId: v.fromTreasuryAccountId,
          toTreasuryAccountId: v.toTreasuryAccountId,
          amount: Number(v.amount) || 0,
          // Zero and absent are the same thing on a walk to the branch; sending
          // an empty string would reach the server as NaN.
          feeAmount: Number(v.feeAmount) || 0,
          feeAccountId: v.feeAccountId || undefined,
          instrumentNo: text(v.instrumentNo),
          reference: text(v.reference),
          notes: text(v.notes),
        };

        return inject(TransfersApi).create(body);
      },
      successToastKey: 'factory.treasuryTransfers.saved',
      embedded: true,
    }),
  ],
})
export class TreasuryTransferFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    TransferRow | null,
    unknown
  >;
  protected readonly form = this.store.form;

  private readonly accountsApi = inject(TreasuryAccountsApi);
  private readonly chartApi = inject(AccountsApi);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly accounts = signal<TreasuryAccountLookup[]>([]);

  /**
   * The chart, for the charge picker.
   *
   * `/accounts/lookup` already drops group headings and retired accounts, so
   * the TYPE is the only scope left — and it is the one that matters: a charge
   * booked to the cash account inflates the balance the transfer just reduced,
   * and it BALANCES.
   */
  private readonly chart = signal<AccountLookup[]>([]);

  protected readonly expenseAccounts = computed(() =>
    this.chart().filter((row) => row.type === 'expense'),
  );

  /** Worth saying out loud: an empty picker otherwise reads as still-loading. */
  protected readonly noExpenseAccounts = computed(
    () => this.chart().length > 0 && this.expenseAccounts().length === 0,
  );


  /**
   * A mirror of the form's value.
   *
   * A `FormGroup` is not a signal, so everything derived from it reads this —
   * a `computed` that reached into the controls would evaluate once and never
   * again, and the destination picker would never re-scope.
   */
  private readonly formValue = signal<Record<string, any>>({});

  protected readonly sourceId = computed(
    () => this.formValue()['fromTreasuryAccountId'] as ObjectId | null,
  );

  /** Same-account and cross-currency both excluded — see the class note. */
  protected readonly targets = computed(() =>
    transferTargets(this.accounts(), this.sourceId()),
  );

  /** `null`, `'currency'` or `'none'` — the form says which. */
  protected readonly emptyTargets = computed(() =>
    noTargetReason(this.accounts(), this.sourceId()),
  );

  /** The source's currency, for the labels. Absent means the base currency. */
  protected readonly sourceCurrency = computed(() => {
    const id = this.sourceId();
    if (!id) return null;
    return (
      this.accounts().find((row) => String(row._id) === String(id))
        ?.currencyCode ?? null
    );
  });

  /** What will actually LEAVE the source: the amount plus the charge. */
  protected readonly leaving = computed(() =>
    amountLeaving({
      amount: Number(this.formValue()['amount']) || 0,
      feeAmount: Number(this.formValue()['feeAmount']) || 0,
    }),
  );

  /** Whether a charge was typed, so the fee account is worth offering. */
  protected readonly hasFee = computed(
    () => (Number(this.formValue()['feeAmount']) || 0) > 0,
  );

  constructor() {
    this.accountsApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.accounts.set(rows));

    this.chartApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.chart.set(rows));


    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.formValue.set(this.form.getRawValue() as Record<string, any>);
        this.clearUnreachableTarget();
      });

    this.formValue.set(this.form.getRawValue() as Record<string, any>);

    /*
     * `FormStore` closes the host dialog itself, carrying the saved RECORD out
     * — so this only navigates. Calling `close(true)` here as well would win
     * the race and hand the list a bare `true` instead of the row.
     */
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        // Straight to the document it made: the next thing anybody does with a
        // draft transfer is post it, and that lives on the details page.
        const row = saved as TransferRow | undefined;
        if (row?._id) {
          void this.router.navigate(['/treasury/transfers', row._id]);
        }
      });
  }

  /**
   * Drops a destination the source no longer allows.
   *
   * Changing the source after picking a destination can leave the control
   * holding an account that is now the source itself, or one in another
   * currency — a value the picker no longer offers, so it renders BLANK while
   * the form still submits it and the server refuses. Clearing it is what makes
   * the scope honest rather than decorative.
   */
  private clearUnreachableTarget(): void {
    const control = this.form.get('toTreasuryAccountId');
    const current = control?.value;
    if (!current) return;

    const reachable = this.targets().some(
      (row) => String(row._id) === String(current),
    );
    if (!reachable) control!.setValue(null, { emitEvent: false });
  }
}
