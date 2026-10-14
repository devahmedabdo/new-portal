import { DecimalPipe } from '@angular/common';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  InjectionToken,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import {
  FormArray,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of, switchMap, tap } from 'rxjs';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, Datepicker, Option, SaControl, Select } from '@space/ui';

import { LookupItem, ObjectId } from '../../../core/models/erp.models';
import { toApiDate } from '../../accounting/data-access/accounting.models';
import { CurrenciesApi } from '../../accounting/data-access/currency.api';
import {
  CurrencyRow,
  toBaseAmount,
} from '../../accounting/data-access/currency.models';
import { ExpensesApi } from '../../expenses/data-access/expenses.api';
import { ExpenseOutstandingRow } from '../../expenses/data-access/expenses.models';
import { PartnersApi } from '../../purchasing/data-access/purchasing.api';
import {
  PaymentsApi,
  PurchaseInvoicesApi,
  SalesInvoicesApi,
} from '../data-access/receivables.api';
import {
  OutstandingRow,
  PaymentPayload,
  PaymentRow,
} from '../data-access/receivables.models';

interface PaymentModalData {
  value: string;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * What one allocation points at, carried IN the control's value.
 *
 * A supplier payment can settle a purchase invoice or an operating expense, and
 * the two go to different id fields — `purchaseInvoiceId` against
 * `expenseId` — because they cleared through different payables. The kind
 * therefore has to survive into `submit`, which sees only the form value and
 * not the picker that produced it.
 *
 * Encoded into the value rather than added as a second control: one picker, one
 * field, and an existing payment reloads into exactly what it would save.
 */
const TARGET_SEPARATOR = ':';

function targetValue(kind: 'invoice' | 'expense', id: unknown): string {
  return kind + TARGET_SEPARATOR + String(id ?? '');
}

function readTarget(value: unknown): { kind: string; id: string } {
  const raw = String(value ?? '');
  const at = raw.indexOf(TARGET_SEPARATOR);
  // An unprefixed value is a purchase or sales invoice from before expenses
  // existed — read it as an invoice rather than dropping the allocation.
  if (at < 0) return { kind: 'invoice', id: raw };
  return { kind: raw.slice(0, at), id: raw.slice(at + 1) };
}

function allocationGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    invoiceId: fb.control('', Validators.required),
    amount: fb.control<number | string>('', [
      Validators.required,
      Validators.min(0.01),
    ]),
    notes: fb.control(''),
  });
}

interface AllocHolder {
  array: FormArray<FormGroup> | null;
}
const ALLOC_HOLDER = new InjectionToken<AllocHolder>('payment-allocations');

/**
 * Record a payment or a receipt, and say which invoices it settles.
 *
 * ## The invoice picker follows the direction
 *
 * A supplier payment settles purchase invoices; a customer receipt settles
 * sales invoices. A partner in this trade is routinely both — a carton plant
 * buys board and sells its trim back — so pointing an allocation at the wrong
 * side is an easy slip, and the server refuses it. Switching direction
 * therefore reloads the picker and **clears the allocations**, because keeping
 * them would leave rows the server is certain to reject.
 *
 * ## Only OUTSTANDING invoices are offered
 *
 * The picker reads `/outstanding`, which is posted invoices with something
 * still owed. A draft is not a debt and a settled invoice has nothing left to
 * allocate to, so offering either would be offering a choice that fails.
 *
 * ## Allocating is optional, and may be partial
 *
 * Money on account is a real state — a customer pays a round figure against
 * nothing in particular and it is applied later. Refusing to save until it is
 * allocated means it is not recorded at all, so the form shows what remains
 * unallocated rather than blocking on it.
 */
@Component({
  selector: 'app-payment-form-modal',
  templateUrl: './payment-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    DecimalPipe,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Datepicker,
    Select,
    Option,
    Btn,
    Alert,
  ],
  providers: [
    { provide: ALLOC_HOLDER, useFactory: (): AllocHolder => ({ array: null }) },
    provideFormStore<PaymentRow | null, PaymentRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          id: fb.control<ObjectId | null>(null),
          direction: fb.control('customer_receipt', Validators.required),
          partnerId: fb.control('', Validators.required),
          paymentDate: fb.control(
            new Date().toISOString().slice(0, 10),
            Validators.required,
          ),
          amount: fb.control<number | string>('', [
            Validators.required,
            Validators.min(0.01),
          ]),
          method: fb.control('bank_transfer'),
          /*
           * WHICH till or bank, beside `method` and not instead of it.
           *
           * `method` says how the money moved; this says where from. They are
           * different facts, and the second is what decides the CASH SIDE of
           * the entry — without it every payment credits one pooled account
           * that reconciles against nothing anybody can physically count.
           *
           * Optional: a payment naming none still posts, against the global
           * cash account, which is what keeps every voucher keyed before
           * treasury existed working.
           */
          treasuryAccountId: fb.control<ObjectId | null>(null),
          instrumentNo: fb.control(''),
          currencyCode: fb.control(''),
          exchangeRate: fb.control<number | string>(''),
          reference: fb.control(''),
          notes: fb.control(''),
          allocations: fb.array<FormGroup>([]),
        });
        inject(ALLOC_HOLDER).array = group.get(
          'allocations',
        ) as FormArray<FormGroup>;
        return group;
      },
      load: () => {
        const { value } = inject<PaymentModalData>(DIALOG_DATA);
        if (value === 'new') return of(null);

        const fb = inject(NonNullableFormBuilder);
        const holder = inject(ALLOC_HOLDER);
        return inject(PaymentsApi)
          .get(value)
          .pipe(
            tap((row) => {
              const needed = row.allocations?.length ?? 0;
              const array = holder.array;
              if (!array) return;
              while (array.length < needed) array.push(allocationGroup(fb));
              while (array.length > needed) array.removeAt(array.length - 1);
            }),
          );
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              direction: row.direction,
              partnerId: String(row.partnerId),
              paymentDate: toApiDate(row.paymentDate) ?? '',
              // The FOREIGN amount — what was typed. Loading the converted one
              // would re-convert it on the next save.
              amount: row.foreignAmount ?? row.amount,
              method: row.method,
              treasuryAccountId: row.treasuryAccountId
                ? String(row.treasuryAccountId)
                : null,
              instrumentNo: row.instrumentNo ?? '',
              currencyCode: row.currencyCode ?? '',
              exchangeRate: row.exchangeRate ?? '',
              reference: row.reference ?? '',
              notes: row.notes ?? '',
              allocations: (row.allocations ?? []).map((a) => ({
                invoiceId: a.expenseId
                  ? targetValue('expense', a.expenseId)
                  : targetValue(
                      'invoice',
                      a.purchaseInvoiceId ?? a.salesInvoiceId ?? '',
                    ),
                // The FOREIGN figure when there is one: `amount` is derived
                // from the invoice's rate, so loading it back and re-sending it
                // would be re-deriving from a figure that was already derived.
                amount: a.foreignAmount ?? a.amount,
                notes: a.notes ?? '',
              })),
            }
          : {
              id: null,
              direction: 'customer_receipt',
              partnerId: '',
              paymentDate: new Date().toISOString().slice(0, 10),
              amount: '',
              method: 'bank_transfer',
              treasuryAccountId: null,
              instrumentNo: '',
              currencyCode: '',
              exchangeRate: '',
              reference: '',
              notes: '',
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(PaymentsApi);
        const isOut = v.direction === 'supplier_payment';

        const foreign = !!v.currencyCode?.trim();

        const allocations = (v.allocations ?? [])
          .filter((a: any) => a.invoiceId && Number(a.amount) > 0)
          .map((a: any) => {
            const target = readTarget(a.invoiceId);
            return {
            /*
             * The side is decided by the DIRECTION, never by the picker: the
             * server refuses an allocation pointing at the wrong kind of
             * document, and a partner is routinely both supplier and customer.
             *
             * The KIND, though, comes from the value — an expense and a
             * purchase invoice are both money out, and they clear through
             * different payables, so the server splits its debit by which one
             * each allocation names.
             */
            ...(target.kind === 'expense'
              ? { expenseId: target.id }
              : isOut
                ? { purchaseInvoiceId: target.id }
                : { salesInvoiceId: target.id }),
            /*
             * On a foreign payment the figure is sent as `foreignAmount` and
             * the server derives the base one FROM THE INVOICE'S OWN RATE.
             *
             * Sending a base amount instead would settle the invoice at the
             * payment's rate, which leaves the payable a few pounds short of
             * closing — for ever, and invisibly, because no aging report drops
             * an invoice that is nearly paid. The difference belongs in the
             * exchange gain-or-loss account, and only the server can put it
             * there.
             */
            ...(foreign
              ? { foreignAmount: round2(Number(a.amount)) }
              : { amount: round2(Number(a.amount)) }),
            ...(a.notes?.trim() ? { notes: a.notes.trim() } : {}),
            };
          });

        const body: PaymentPayload = {
          direction: v.direction,
          partnerId: v.partnerId,
          paymentDate: v.paymentDate,
          amount: round2(Number(v.amount) || 0),
          method: v.method,
          allocations,
        };
        // Only when set: an empty string would reach the server as an invalid
        // ObjectId rather than as "no treasury account named".
        if (v.treasuryAccountId) body.treasuryAccountId = v.treasuryAccountId;
        if (v.instrumentNo?.trim()) body.instrumentNo = v.instrumentNo.trim();
        if (v.reference?.trim()) body.reference = v.reference.trim();
        if (v.notes?.trim()) body.notes = v.notes.trim();
        if (v.currencyCode?.trim()) {
          body.currencyCode = v.currencyCode.trim().toUpperCase();
          const override = Number(v.exchangeRate);
          if (Number.isFinite(override) && override > 0) {
            body.exchangeRate = override;
          }
        }

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.payments.saved',
      embedded: true,
    }),
  ],
})
export class PaymentFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    PaymentRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew =
    inject<PaymentModalData>(DIALOG_DATA).value === 'new';

  protected readonly partners = signal<LookupItem[]>([]);
  protected readonly currencies = signal<CurrencyRow[]>([]);
  /** Posted invoices with something still owed — the only ones worth offering. */
  protected readonly invoices = signal<OutstandingRow[]>([]);
  /**
   * Posted expenses recorded ON CREDIT with something still owed.
   *
   * Money out only. A `paid` voucher settled itself at the till and the server
   * refuses an allocation to one, so it is never in this list.
   */
  protected readonly expenses = signal<ExpenseOutstandingRow[]>([]);

  private readonly direction = signal<string>('customer_receipt');
  private readonly amountValue = signal<number | string>('');
  private readonly allocationValues = signal<(number | string)[]>([]);

  private readonly partnersApi = inject(PartnersApi);
  private readonly currenciesApi = inject(CurrenciesApi);
  private readonly purchaseApi = inject(PurchaseInvoicesApi);
  private readonly salesApi = inject(SalesInvoicesApi);
  private readonly expensesApi = inject(ExpensesApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(NonNullableFormBuilder);

  protected get allocations(): FormArray<FormGroup> {
    return this.form.get('allocations') as FormArray<FormGroup>;
  }

  protected readonly baseCode = computed(
    () => this.currencies().find((row) => row.isBaseCurrency)?.code ?? '',
  );

  protected readonly foreignCurrencies = computed(() =>
    this.currencies().filter((row) => !row.isBaseCurrency),
  );

  protected readonly isForeign = computed(() => {
    const chosen = String(this.form.get('currencyCode')?.value ?? '').trim();
    return !!chosen && chosen.toUpperCase() !== this.baseCode();
  });

  /** What the payment will be worth in the books. */
  protected readonly baseAmount = computed(() => {
    if (!this.isForeign()) return null;
    const rate = Number(this.form.get('exchangeRate')?.value);
    if (!Number.isFinite(rate) || rate <= 0) return null;
    return toBaseAmount(Number(this.amountValue()) || 0, rate);
  });

  protected readonly allocatedTotal = computed(() =>
    round2(
      this.allocationValues().reduce<number>(
        (sum, a) => sum + (Number(a) || 0),
        0,
      ),
    ),
  );

  /**
   * What is not yet applied to an invoice.
   *
   * Shown rather than blocked on: money on account is a real state, and the
   * form's job is to make it visible so somebody comes back to it.
   */
  protected readonly unallocated = computed(() =>
    round2((Number(this.amountValue()) || 0) - this.allocatedTotal()),
  );

  /** Over-allocating is refused server-side, so the form says so first. */
  protected readonly overAllocated = computed(() => this.unallocated() < -0.009);

  constructor() {
    /*
     * The partner list follows the DIRECTION, and is scoped in the query.
     *
     * It was fetched unscoped — every partner, supplier and customer alike —
     * which is the one thing `PartnersApi.lookup` documents you must not do.
     * Two consequences, and the quiet one is the worse:
     *
     * - it offers a choice the save rejects. A customer named on a supplier
     *   payment comes back `partnerNotSupplier`, after the form was filled in;
     * - the lookup is capped at 50 rows SERVER-side, so on an installation with
     *   a real partner list the customers consume slots and suppliers simply
     *   stop appearing. Nothing errors; a supplier is just absent from a list
     *   that looks complete.
     *
     * `switchMap` so flipping the direction twice cannot leave the slower,
     * older request landing last.
     */
    toObservable(this.direction)
      .pipe(
        switchMap((direction) =>
          direction === 'supplier_payment'
            ? this.partnersApi.suppliers()
            : this.partnersApi.customers(),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((rows) => this.partners.set(rows));

    this.currenciesApi
      .active()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.currencies.set(rows));

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.sync());
    this.sync();

    // Reload the picker when the direction changes — and clear the allocations
    // with it, because rows pointing at the other side are rows the server is
    // certain to reject.
    effect(() => {
      const dir = this.direction();
      const isOut = dir === 'supplier_payment';
      const api = isOut ? this.purchaseApi : this.salesApi;
      api
        .outstanding()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((rows) => this.invoices.set(rows));

      // Expenses are money OUT only, so a customer receipt clears the list
      // rather than offering rows the server would refuse.
      if (!isOut) {
        this.expenses.set([]);
        return;
      }
      this.expensesApi
        .outstanding()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((rows) => this.expenses.set(rows));
    });

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }

  private sync(): void {
    const dir = String(this.form.get('direction')?.value ?? '');
    if (dir && dir !== this.direction()) {
      this.direction.set(dir);
      // Only clear on a genuine change, and never while loading an existing
      // payment — which would wipe the very rows just patched in.
      if (this.isNew) {
        this.allocations.clear();
        /*
         * And the PARTNER, for the same reason the allocations go.
         *
         * The list it was picked from is the other direction's — a supplier on
         * a customer receipt is refused with `partnerNotCustomer`. Leaving the
         * id behind while the options under it change is how a form ends up
         * showing a name that is no longer one of its own choices.
         */
        this.form.get('partnerId')?.setValue('', { emitEvent: false });
      }
    }
    this.amountValue.set(this.form.get('amount')?.value ?? '');
    this.allocationValues.set(
      this.allocations.controls.map((g) => g.get('amount')?.value ?? ''),
    );
  }

  protected addAllocation(): void {
    this.allocations.push(allocationGroup(this.fb));
    this.sync();
  }

  protected removeAllocation(index: number): void {
    this.allocations.removeAt(index);
    this.sync();
  }

  /**
   * The label for one outstanding invoice, with what is left on it.
   *
   * `remainingAmount` is in the BASE currency — it is `total − paid` computed
   * in the database — so the invoice's own code is shown beside it when the two
   * differ, rather than presenting a pound figure as though it were dollars.
   */
  protected invoiceLabel(row: OutstandingRow): string {
    const name = row.supplierInvoiceNo || row.code;
    const suffix = row.currencyCode ? ` ${this.baseCode()}` : '';
    return `${name} — ${row.remainingAmount}${suffix}`;
  }

  /** The same label for an expense, keyed on ITS own identifiers. */
  protected expenseLabel(row: ExpenseOutstandingRow): string {
    const name = row.documentNo || row.code;
    const suffix = row.currencyCode ? ` ${this.baseCode()}` : '';
    return `${name} — ${row.remainingAmount}${suffix}`;
  }

  protected readonly targetValue = targetValue;
}
