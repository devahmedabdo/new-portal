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
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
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

import { ObjectId, LookupItem } from '../../../core/models/erp.models';
import { toApiDate } from '../../accounting/data-access/accounting.models';
import { CurrenciesApi } from '../../accounting/data-access/currency.api';
import { CurrencyRow, toBaseAmount } from '../../accounting/data-access/currency.models';
import {
  codesForSide,
  TaxCodeLookup,
  taxOf,
} from '../../accounting/data-access/tax-code.models';
import { ItemsApi } from '../../inventory/data-access/inventory.api';
import { PartnersApi } from '../../purchasing/data-access/purchasing.api';
import { SalesInvoicesApi } from '../data-access/receivables.api';
import {
  SalesInvoicePayload,
  SalesInvoiceRow,
} from '../data-access/receivables.models';

interface InvoiceModalData {
  value: string;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** One empty line. Two would suggest an invoice needs two, and it does not. */
function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    itemId: fb.control('', Validators.required),
    quantity: fb.control<number | string>('', [
      Validators.required,
      Validators.min(0.001),
    ]),
    unitPrice: fb.control<number | string>('', [
      Validators.required,
      Validators.min(0),
    ]),
    notes: fb.control(''),
  });
}

/**
 * Holds the lines array so `load` can grow it before the store patches.
 *
 * The same device the journal editor uses: a `FormArray` patched with more rows
 * than it has silently drops the extras, so it has to be sized first.
 */
interface LinesHolder {
  array: FormArray<FormGroup> | null;
}
const LINES_HOLDER = new InjectionToken<LinesHolder>('sales-invoice-lines');

/**
 * Enter or correct a customer invoice.
 *
 * ## Drafts only
 *
 * A posted invoice is a liability in the books and the list offers no edit for
 * one. If a posted invoice ever reaches this form it is a bug in the caller,
 * not a state to design for.
 *
 * ## Prices are typed in the INVOICE's currency
 *
 * The server converts and stores the base figure, so what goes in is what the
 * customer charged. On load the **foreign** figure comes back for the same
 * reason: reading the converted one would re-convert it on the next save.
 *
 * ## Naming the delivery notes is what makes the two checks possible
 *
 * With notes named, the server refuses billing a despatch **twice** — which is
 * how a customer relationship ends, and which is invisible from this side — and
 * refuses billing more than actually left the warehouse. It is optional because
 * a service line or a freight charge has no despatch behind it.
 */
@Component({
  selector: 'app-sales-invoice-form-modal',
  templateUrl: './sales-invoice-form-modal.html',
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
    provideFormStore<SalesInvoiceRow | null, SalesInvoiceRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          id: fb.control<ObjectId | null>(null),
          partnerId: fb.control('', Validators.required),
          invoiceDate: fb.control(
            new Date().toISOString().slice(0, 10),
            Validators.required,
          ),
          dueDate: fb.control(''),
          deliveryNoteIds: fb.control<string[]>([]),
          currencyCode: fb.control(''),
          exchangeRate: fb.control<number | string>(''),
          reference: fb.control(''),
          notes: fb.control(''),
          /**
           * Which rate was applied. Optional — an invoice may be untaxed, and
           * every one raised before the catalogue existed has none.
           */
          taxCodeId: fb.control<ObjectId | null>(null),
          /**
           * OUTPUT tax. A liability — never part of revenue.
           *
           * Filled in from the code when one is picked, and editable
           * afterwards: what stands here is what is billed.
           */
          taxAmount: fb.control<number | null>(null),
          lines: fb.array([lineGroup(fb)]),
        });
        inject(LINES_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      load: () => {
        const { value } = inject<InvoiceModalData>(DIALOG_DATA);
        if (value === 'new') return of(null);

        const fb = inject(NonNullableFormBuilder);
        const holder = inject(LINES_HOLDER);
        return inject(SalesInvoicesApi)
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
              partnerId: String(row.partnerId),
              invoiceDate: toApiDate(row.invoiceDate) ?? '',
              dueDate: toApiDate(row.dueDate) ?? '',
              deliveryNoteIds: (row.deliveryNoteIds ?? []).map(String),
              currencyCode: row.currencyCode ?? '',
              exchangeRate: row.exchangeRate ?? '',
              reference: row.reference ?? '',
              notes: row.notes ?? '',
              taxCodeId: row.taxCodeId ? String(row.taxCodeId) : null,
              taxAmount: row.taxAmount ?? null,
              lines: (row.lines ?? []).map((line) => ({
                itemId: String(line.itemId),
                quantity: line.quantity,
                // The FOREIGN price — what was typed. Loading `unitPrice`, the
                // converted figure, would re-convert it on the next save and
                // multiply the invoice by the rate a second time.
                unitPrice: line.foreignUnitPrice ?? line.unitPrice,
                notes: line.notes ?? '',
              })),
            }
          : {
              id: null,
              partnerId: '',
              invoiceDate: new Date().toISOString().slice(0, 10),
              dueDate: '',
              deliveryNoteIds: [],
              currencyCode: '',
              exchangeRate: '',
              reference: '',
              notes: '',
              taxCodeId: null,
              taxAmount: null,
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(SalesInvoicesApi);

        const lines = (v.lines ?? [])
          // A row somebody added and never filled is dropped rather than sent
          // as a line with no item, which the server would refuse.
          .filter((line: any) => line.itemId)
          .map((line: any) => ({
            itemId: line.itemId,
            quantity: Number(line.quantity) || 0,
            unitPrice: round2(Number(line.unitPrice) || 0),
            ...(line.notes?.trim() ? { notes: line.notes.trim() } : {}),
          }));

        const body: SalesInvoicePayload = {
          partnerId: v.partnerId,
          invoiceDate: v.invoiceDate,
          // Only the tax is sent: the subtotal and total are derived server
          // side and stripped, so sending them could only ever disagree.
          /*
           * An EMPTY STRING when there is no code, never `null` and never
           * omitted.
           *
           * `StripNullsPipe` on the server DELETES any key whose value is
           * `null` before validation, so a `null` here would be silently
           * indistinguishable from not mentioning the field — and the invoice
           * would go on naming a code this form no longer shows. `''` is what
           * the empty `<sa-option>` emits anyway.
           */
          taxCodeId: v.taxCodeId || '',
          taxAmount: Number(v.taxAmount) || 0,
          lines,
        };
        if (v.dueDate) body.dueDate = v.dueDate;
        if (v.deliveryNoteIds?.length) body.deliveryNoteIds = v.deliveryNoteIds;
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
      successToastKey: 'factory.salesInvoices.saved',
      embedded: true,
    }),
  ],
})
export class SalesInvoiceFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    SalesInvoiceRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew =
    inject<InvoiceModalData>(DIALOG_DATA).value === 'new';

  protected readonly customers = signal<LookupItem[]>([]);
  protected readonly items = signal<LookupItem[]>([]);
  protected readonly currencies = signal<CurrencyRow[]>([]);

  /** Mirrors the line values so the total can be a `computed`. */
  private readonly lineValues = signal<
    { quantity: number | string; unitPrice: number | string }[]
  >([]);

  private readonly partnersApi = inject(PartnersApi);
  private readonly itemsApi = inject(ItemsApi);
  private readonly currenciesApi = inject(CurrenciesApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly holder = inject(LINES_HOLDER);

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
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

  /** The invoice total in the currency it was typed in. */
  protected readonly typedTotal = computed(() =>
    round2(
      this.lineValues().reduce(
        (sum, line) =>
          sum + (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0),
        0,
      ),
    ),
  );

  /**
   * Subtotal + tax — what the customer actually owes.
   *
   * Shown live because the tax is TYPED: the user is its only source, and a
   * figure whose effect they cannot see is one they cannot check.
   */
  protected readonly grandTotal = computed(() => {
    const tax = Number(this.form.get('taxAmount')?.value) || 0;
    return Math.round((this.typedTotal() + tax) * 100) / 100;
  });

  /**
   * What the invoice will be worth in the books.
   *
   * Shown beside the typed total because a 3,500 USD invoice lands as 178,890
   * EGP, and somebody who cannot see that before saving cannot check it.
   */
  protected readonly baseTotal = computed(() => {
    if (!this.isForeign()) return null;
    const rate = Number(this.form.get('exchangeRate')?.value);
    if (!Number.isFinite(rate) || rate <= 0) return null;
    return toBaseAmount(this.typedTotal(), rate);
  });


  /**
   * Codes usable on this side of the trade — `both` always qualifies.
   *
   * The lookup does not scope itself, on purpose: one endpoint serves both
   * forms and each filters to what it may legally use. A sales-only code sent
   * on a purchase invoice is refused with `taxCodeDirection`, and a choice
   * that can only be a mistake should not be offered in the first place.
   */
  protected codesForThisSide(rows: unknown): TaxCodeLookup[] {
    return codesForSide((rows ?? []) as TaxCodeLookup[], 'sales');
  }

  /**
   * Fills the tax in from the code that was just picked.
   *
   * ## The catalogue proposes; the document decides
   *
   * It writes the figure and then leaves it alone — the control stays editable,
   * and whatever stands when the form is submitted is what is billed. A
   * rounding convention, a part-exempt line or a supplier who simply charged
   * something else all end with the invoice saying what actually happened.
   *
   * ## `(chosed)` fires on a USER pick, never on `patchValue`
   *
   * Which is exactly right here. Loading an existing invoice must NOT
   * recompute: that invoice snapshotted its own rate when it was written, and
   * re-deriving the figure from today's catalogue would silently re-price
   * history the moment somebody opened an old draft to fix a typo.
   *
   * ## Clearing the code leaves the amount alone
   *
   * An invoice may legitimately carry a tax figure and no code — every one
   * raised before this catalogue existed does. Wiping what somebody typed is
   * never the helpful reading of "no code".
   */
  protected applyTaxCode(rows: unknown): void {
    const chosen = String(this.form.get('taxCodeId')?.value ?? '');
    const row = ((rows ?? []) as TaxCodeLookup[]).find(
      (option) => String(option._id) === chosen,
    );
    if (!row) return;

    this.form
      .get('taxAmount')
      ?.setValue(taxOf(this.typedTotal(), Number(row.rate) || 0));
  }

  constructor() {
    this.partnersApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.customers.set(rows));

    this.itemsApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.items.set(rows));

    this.currenciesApi
      .active()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.currencies.set(rows));

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncTotals());
    this.syncTotals();

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }

  private syncTotals(): void {
    this.lineValues.set(
      this.lines.controls.map((group) => ({
        quantity: group.get('quantity')?.value ?? '',
        unitPrice: group.get('unitPrice')?.value ?? '',
      })),
    );
  }

  protected addLine(): void {
    this.lines.push(lineGroup(this.fb));
    this.syncTotals();
  }

  protected removeLine(index: number): void {
    // One line always remains: an invoice with none cannot be saved, and an
    // empty editor gives nothing to type into.
    if (this.lines.length <= 1) return;
    this.lines.removeAt(index);
    this.syncTotals();
  }
}
