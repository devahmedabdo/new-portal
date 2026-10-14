import { DecimalPipe } from '@angular/common';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  InjectionToken,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormArray,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of, tap } from 'rxjs';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import {
  Alert,
  Btn,
  Datepicker,
  Option,
  SaControl,
  Select,
} from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { AccountsApi } from '../../accounting/data-access/accounting.api';
import {
  AccountLookup,
  toApiDate,
} from '../../accounting/data-access/accounting.models';
import { CurrenciesApi } from '../../accounting/data-access/currency.api';
import {
  CurrencyRow,
  toBaseAmount,
} from '../../accounting/data-access/currency.models';
import { ExpensesApi } from '../data-access/expenses.api';
import {
  ExpensePayload,
  ExpenseRow,
  subtotalOf,
  totalOf,
} from '../data-access/expenses.models';

interface ExpenseModalData {
  value: string;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** One empty line. Two would suggest a bill needs two, and it does not. */
function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    categoryId: fb.control('', Validators.required),
    amount: fb.control<number | string>('', [
      Validators.required,
      Validators.min(0.01),
    ]),
    departmentId: fb.control<ObjectId | null>(null),
    description: fb.control(''),
  });
}

/**
 * Holds the lines array so `load` can grow it before the store patches.
 *
 * The same device the invoice and journal editors use: a `FormArray` patched
 * with more rows than it has silently drops the extras, so it has to be sized
 * first.
 */
interface LinesHolder {
  array: FormArray<FormGroup> | null;
}
const LINES_HOLDER = new InjectionToken<LinesHolder>('expense-lines');

/**
 * Record an operating expense.
 *
 * ## There is no account picker, and that is the point
 *
 * A line names a CATEGORY; the server resolves the account from it and
 * snapshots it onto the line. Offering an account here would make the catalogue
 * decorative and would let somebody book fuel to a revenue account — which
 * balances.
 *
 * ## `settlement` decides which half of the form exists
 *
 * **Paid** wants a till or a bank; **on credit** wants a payee and a due date.
 * Neither is a stage of the other, so the fields swap rather than stacking:
 * `paymentAccountId` on a credit voucher is silently dropped server-side, and a
 * credit voucher with no `partnerId` is refused outright — a debt owed to
 * nobody can never be matched or cleared.
 *
 * ## Only ONE figure on this form is typed
 *
 * `subtotalAmount` and `totalAmount` are derived server-side and are stripped
 * if sent. `taxAmount` is typed, and it is the **recoverable** half only: an
 * asset the factory will reclaim, booked to its own account. A tax that cannot
 * be reclaimed is part of what the thing cost and belongs in a line — putting
 * it here moves real cost off the income statement into a receivable nobody
 * will ever collect.
 *
 * ## Figures are typed in the BILL's currency
 *
 * The server converts and stores the base ones, so what goes in is what the
 * bill said. On load the **foreign** figures come back for the same reason:
 * reading the converted ones would re-convert them on the next save and
 * multiply the voucher by the rate a second time.
 */
@Component({
  selector: 'app-expense-form-modal',
  templateUrl: './expense-form-modal.html',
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
    { provide: LINES_HOLDER, useFactory: (): LinesHolder => ({ array: null }) },
    provideFormStore<ExpenseRow | null, ExpenseRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          id: fb.control<ObjectId | null>(null),
          expenseDate: fb.control(
            new Date().toISOString().slice(0, 10),
            Validators.required,
          ),
          settlement: fb.control('paid', Validators.required),
          partnerId: fb.control<ObjectId | null>(null),
          payeeName: fb.control(''),
          documentNo: fb.control(''),
          dueDate: fb.control(''),
          taxAmount: fb.control<number | string>(''),
          paymentAccountId: fb.control<ObjectId | null>(null),
          currencyCode: fb.control(''),
          exchangeRate: fb.control<number | string>(''),
          reference: fb.control(''),
          notes: fb.control(''),
          lines: fb.array([lineGroup(fb)]),
        });
        inject(LINES_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      load: () => {
        const { value } = inject<ExpenseModalData>(DIALOG_DATA);
        if (value === 'new') return of(null);

        const fb = inject(NonNullableFormBuilder);
        const holder = inject(LINES_HOLDER);
        return inject(ExpensesApi)
          .get(value)
          .pipe(
            tap((row) => {
              const needed = Math.max(row.lines?.length ?? 0, 1);
              const array = holder.array;
              if (!array) return;
              while (array.length < needed) array.push(lineGroup(fb));
              while (array.length > needed) array.removeAt(array.length - 1);
            }),
          );
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              expenseDate: toApiDate(row.expenseDate) ?? '',
              settlement: row.settlement,
              partnerId: row.partnerId ? String(row.partnerId) : null,
              payeeName: row.payeeName ?? '',
              documentNo: row.documentNo ?? '',
              dueDate: toApiDate(row.dueDate) ?? '',
              // `||`, not `??`: a stored 0 and an absent figure mean the same
              // thing here, and `??` would pass a foreign zero through and
              // render the empty side as a zero somebody appears to have typed.
              taxAmount: row.foreignTaxAmount || row.taxAmount || '',
              paymentAccountId: row.paymentAccountId
                ? String(row.paymentAccountId)
                : null,
              currencyCode: row.currencyCode ?? '',
              exchangeRate: row.exchangeRate ?? '',
              reference: row.reference ?? '',
              notes: row.notes ?? '',
              lines: (row.lines ?? []).map((line) => ({
                categoryId: String(line.categoryId),
                // The FOREIGN amount — what was typed. Loading the converted
                // one would re-convert it on the next save.
                amount: line.foreignAmount ?? line.amount,
                departmentId: line.departmentId
                  ? String(line.departmentId)
                  : null,
                description: line.description ?? '',
              })),
            }
          : {
              id: null,
              expenseDate: new Date().toISOString().slice(0, 10),
              settlement: 'paid',
              partnerId: null,
              payeeName: '',
              documentNo: '',
              dueDate: '',
              taxAmount: '',
              paymentAccountId: null,
              currencyCode: '',
              exchangeRate: '',
              reference: '',
              notes: '',
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(ExpensesApi);
        const onCredit = v.settlement === 'on_credit';

        const lines = (v.lines ?? [])
          // A row somebody added and never filled is dropped rather than sent
          // as a line with no category, which the server would refuse.
          .filter((line: any) => line.categoryId && Number(line.amount) > 0)
          .map((line: any) => ({
            categoryId: line.categoryId,
            amount: round2(Number(line.amount) || 0),
            ...(line.departmentId ? { departmentId: line.departmentId } : {}),
            ...(line.description?.trim()
              ? { description: line.description.trim() }
              : {}),
          }));

        const body: ExpensePayload = {
          expenseDate: v.expenseDate,
          settlement: v.settlement,
          lines,
        };

        if (v.partnerId) body.partnerId = v.partnerId;
        if (v.payeeName?.trim()) body.payeeName = v.payeeName.trim();
        if (v.documentNo?.trim()) body.documentNo = v.documentNo.trim();

        // Only where it means something. A due date left behind on a voucher
        // switched to `paid` would state terms for a debt that does not exist,
        // and a payment account on a credit one is a field the entry ignores.
        if (onCredit && v.dueDate) body.dueDate = v.dueDate;
        if (!onCredit && v.paymentAccountId) {
          body.paymentAccountId = v.paymentAccountId;
        }

        const tax = Number(v.taxAmount);
        if (Number.isFinite(tax) && tax > 0) body.taxAmount = round2(tax);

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
      successToastKey: 'factory.expenses.saved',
      embedded: true,
    }),
  ],
})
export class ExpenseFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    ExpenseRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew =
    inject<ExpenseModalData>(DIALOG_DATA).value === 'new';

  protected readonly currencies = signal<CurrencyRow[]>([]);
  private readonly accounts = signal<AccountLookup[]>([]);

  /** Mirrors the form so the totals and the guards can be `computed`. */
  private readonly lineValues = signal<{ amount: number | string }[]>([]);
  private readonly settlementValue = signal<string>('paid');
  private readonly taxValue = signal<number | string>('');
  private readonly partnerValue = signal<string | null>(null);

  private readonly currenciesApi = inject(CurrenciesApi);
  private readonly accountsApi = inject(AccountsApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(NonNullableFormBuilder);

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }

  protected readonly onCredit = computed(
    () => this.settlementValue() === 'on_credit',
  );

  /**
   * A credit voucher with no payee — refused server-side.
   *
   * Shown the instant the toggle moves rather than at save time: a debt owed to
   * nobody can never be matched or cleared, and the payment that settles it
   * carries a partner of its own.
   */
  protected readonly payeeMissing = computed(
    () => this.onCredit() && !this.partnerValue(),
  );

  /**
   * The tills and banks a paid voucher can leave from.
   *
   * Asset accounts only. `/accounts/lookup` already drops group headings and
   * retired accounts, so the type is the one scope left to apply — and passing
   * it is what stops the picker offering a choice the save would reject.
   */
  protected readonly cashAccounts = computed(() =>
    this.accounts().filter((row) => row.type === 'asset'),
  );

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

  /** Σ of the lines, in the currency they were typed in. */
  protected readonly subtotal = computed(() => subtotalOf(this.lineValues()));

  /**
   * `subtotal + tax`, in the typed currency.
   *
   * The tax is ADDED rather than folded in: it is recoverable, so it lands on
   * an asset account and never reaches an expense one. The server computes the
   * same figure the same way, and a form that disagreed with it before saving
   * is a form nobody trusts.
   */
  protected readonly total = computed(() =>
    totalOf(this.subtotal(), this.taxValue()),
  );

  /**
   * What the voucher will be worth in the books.
   *
   * Shown beside the typed total because a 3,500 USD bill lands as 178,890 EGP,
   * and somebody who cannot see that before saving cannot check it.
   */
  protected readonly baseTotal = computed(() => {
    if (!this.isForeign()) return null;
    const rate = Number(this.form.get('exchangeRate')?.value);
    if (!Number.isFinite(rate) || rate <= 0) return null;
    return toBaseAmount(this.total(), rate);
  });

  constructor() {
    // The partner list comes from `<sa-select api="partner">` now: unscoped on
    // purpose, because an expense is paid to bodies that are not suppliers.
    this.currenciesApi
      .active()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.currencies.set(rows));

    this.accountsApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.accounts.set(rows));

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.sync());
    this.sync();

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }

  private sync(): void {
    this.lineValues.set(
      this.lines.controls.map((group) => ({
        amount: group.get('amount')?.value ?? '',
      })),
    );
    this.settlementValue.set(
      String(this.form.get('settlement')?.value ?? 'paid'),
    );
    this.taxValue.set(this.form.get('taxAmount')?.value ?? '');
    this.partnerValue.set(
      (this.form.get('partnerId')?.value as string | null) ?? null,
    );
  }

  protected addLine(): void {
    this.lines.push(lineGroup(this.fb));
    this.sync();
  }

  protected removeLine(index: number): void {
    // One line always remains: a voucher with none cannot be saved, and an
    // empty editor gives nothing to type into.
    if (this.lines.length <= 1) return;
    this.lines.removeAt(index);
    this.sync();
  }
}
