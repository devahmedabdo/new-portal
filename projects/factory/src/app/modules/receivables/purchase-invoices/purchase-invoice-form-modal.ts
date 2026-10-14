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
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import {
  FormArray,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { of, switchMap, tap } from 'rxjs';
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

import { ViewField } from '../../../shared/view-field/view-field';
import { ObjectId, LookupItem } from '../../../core/models/erp.models';
import { toApiDate } from '../../accounting/data-access/accounting.models';
import { CurrenciesApi } from '../../accounting/data-access/currency.api';
import { CurrencyRow, toBaseAmount } from '../../accounting/data-access/currency.models';
import {
  codesForSide,
  TaxCodeLookup,
  taxOf,
} from '../../accounting/data-access/tax-code.models';
import { GoodsReceiptsApi } from '../../purchasing/data-access/purchasing.api';
import { ItemsApi } from '../../inventory/data-access/inventory.api';
import { PurchaseInvoicesApi } from '../data-access/receivables.api';
import {
  PurchaseInvoicePayload,
  PurchaseInvoiceRow,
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
const LINES_HOLDER = new InjectionToken<LinesHolder>('purchase-invoice-lines');

/**
 * Enter or correct a supplier invoice.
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
 * supplier charged. On load the **foreign** figure comes back for the same
 * reason: reading the converted one would re-convert it on the next save.
 *
 * ## Naming the goods receipts is what makes the check possible
 *
 * With receipts named, the server refuses an invoice claiming more than they
 * accepted — which is the discrepancy the whole document exists to surface. It
 * is optional because a freight charge or a service has nothing to match
 * against, and refusing those would make the module unable to record half of
 * what a factory is invoiced for.
 */
@Component({
  selector: 'app-purchase-invoice-form-modal',
  templateUrl: './purchase-invoice-form-modal.html',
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
    ViewField,
  ],
  providers: [
    { provide: LINES_HOLDER, useFactory: (): LinesHolder => ({ array: null }) },
    provideFormStore<PurchaseInvoiceRow | null, PurchaseInvoiceRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          id: fb.control<ObjectId | null>(null),
          supplierInvoiceNo: fb.control('', Validators.required),
          partnerId: fb.control('', Validators.required),
          invoiceDate: fb.control(
            new Date().toISOString().slice(0, 10),
            Validators.required,
          ),
          dueDate: fb.control(''),
          goodsReceiptIds: fb.control<string[]>([]),
          currencyCode: fb.control(''),
          exchangeRate: fb.control<number | string>(''),
          reference: fb.control(''),
          notes: fb.control(''),
          /**
           * Which rate the supplier charged. Optional — an invoice may be
           * untaxed, and every one raised before the catalogue existed has none.
           */
          taxCodeId: fb.control<ObjectId | null>(null),
          /**
           * Recoverable INPUT tax. The totals around it are derived.
           *
           * Filled in from the code when one is picked, and editable
           * afterwards: what stands here is what the supplier's paper says.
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
        return inject(PurchaseInvoicesApi)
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
              supplierInvoiceNo: row.supplierInvoiceNo,
              partnerId: String(row.partnerId),
              invoiceDate: toApiDate(row.invoiceDate) ?? '',
              dueDate: toApiDate(row.dueDate) ?? '',
              goodsReceiptIds: (row.goodsReceiptIds ?? []).map(String),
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
              supplierInvoiceNo: '',
              partnerId: '',
              invoiceDate: new Date().toISOString().slice(0, 10),
              dueDate: '',
              goodsReceiptIds: [],
              currencyCode: '',
              exchangeRate: '',
              reference: '',
              notes: '',
              taxCodeId: null,
              taxAmount: null,
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(PurchaseInvoicesApi);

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

        const body: PurchaseInvoicePayload = {
          supplierInvoiceNo: v.supplierInvoiceNo.trim(),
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
        if (v.goodsReceiptIds?.length) body.goodsReceiptIds = v.goodsReceiptIds;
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
      successToastKey: 'factory.purchaseInvoices.saved',
      embedded: true,
    }),
  ],
})
export class PurchaseInvoiceFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    PurchaseInvoiceRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew =
    inject<InvoiceModalData>(DIALOG_DATA).value === 'new';
  protected readonly items = signal<LookupItem[]>([]);
  protected readonly currencies = signal<CurrencyRow[]>([]);

  /**
   * The receipts this invoice may bill for — this supplier's, posted.
   *
   * Empty until a supplier is chosen, because there is no such thing as "the
   * receipts" without one.
   */
  protected readonly receipts = signal<LookupItem[]>([]);

  /**
   * Mirrors the form's own values so every figure below can be a `computed`.
   *
   * ## A `computed` that reads `form.get(…).value` does not depend on it
   *
   * There is no signal in that read, so the computed memoises on whatever
   * signals it DID touch and then never runs again. `isForeign` read the
   * currency control and the currency LIST — so once the list had loaded,
   * picking USD changed nothing it was watching and the exchange-rate input
   * never appeared. The totals only looked right because they happened to sit
   * downstream of the line mirror, which is replaced on every change.
   *
   * One snapshot, written from `valueChanges`, makes the dependency real
   * instead of accidental.
   */
  private readonly snapshot = signal<{
    lines: { quantity: number | string; unitPrice: number | string }[];
    partnerId: string;
    currencyCode: string;
    exchangeRate: number | string;
    taxAmount: number | string | null;
  }>({
    lines: [],
    partnerId: '',
    currencyCode: '',
    exchangeRate: '',
    taxAmount: null,
  });

  private readonly itemsApi = inject(ItemsApi);
  private readonly receiptsApi = inject(GoodsReceiptsApi);
  /** Previous supplier, so a LOAD is not mistaken for a change. */
  private lastPartnerId = '';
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

  /** The chosen supplier — what the receipts picker is scoped by. */
  protected readonly partnerId = computed(() => this.snapshot().partnerId);

  protected readonly isForeign = computed(() => {
    const chosen = this.snapshot().currencyCode.trim();
    return !!chosen && chosen.toUpperCase() !== this.baseCode();
  });

  /**
   * The code to print beside a typed figure, or `''` for the books' own.
   *
   * Empty on the base currency because "26,400 EGP" on a screen whose every
   * other figure is EGP is noise; on a foreign invoice it is the whole point.
   */
  protected readonly currencyLabel = computed(() =>
    this.snapshot().currencyCode.trim(),
  );

  /**
   * One entry per line, derived once per form change.
   *
   * The template used to multiply the two controls inline — two `get()` calls
   * per row on every change-detection pass, whatever caused it.
   *
   * `total` is left UNROUNDED: the display pipe rounds it for the eye, while
   * the sum below rounds once at the end. Rounding each line first and adding
   * the results is a different number, and it is not the server's.
   */
  protected readonly lineVms = computed(() =>
    this.snapshot().lines.map((line) => ({
      total: (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0),
    })),
  );

  /** The invoice total in the currency it was typed in. */
  protected readonly typedTotal = computed(() =>
    round2(this.lineVms().reduce((sum, line) => sum + line.total, 0)),
  );


  /**
   * Subtotal + tax — what actually changes hands.
   *
   * Shown live because the tax is TYPED: the user is the only source of it, and
   * a figure they cannot see the effect of is one they cannot check. The server
   * derives the same sum, so the two must agree before the save, not after.
   */
  protected readonly grandTotal = computed(() => {
    const tax = Number(this.snapshot().taxAmount) || 0;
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
    const rate = Number(this.snapshot().exchangeRate);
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
    return codesForSide((rows ?? []) as TaxCodeLookup[], 'purchase');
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
      .subscribe(() => this.syncSnapshot());
    this.syncSnapshot();

    /*
     * The receipts follow the supplier.
     *
     * `switchMap` rather than a fresh subscription per change: switching
     * supplier twice quickly would otherwise leave two requests in flight, and
     * the slower one — the OLD supplier's — could land last and fill the picker
     * with the wrong factory's deliveries.
     *
     * This also covers the edit case: `toForm` patches `partnerId`, which is a
     * value change like any other, so an existing invoice loads its supplier's
     * receipts without the caller arranging anything.
     */
    toObservable(this.partnerId)
      .pipe(
        switchMap((partnerId) =>
          partnerId ? this.receiptsApi.invoiceable(partnerId) : of([]),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((rows) => this.receipts.set(rows));

    /*
     * Changing the supplier CLEARS the chosen receipts.
     *
     * They belong to the supplier they were picked under. Left alone, the form
     * would carry one supplier's delivery into another's invoice — which the
     * server now refuses (`receiptOtherSupplier`), but a save that fails on
     * something invisible is a worse screen than one that never offered it.
     *
     * Guarded on a previous value that was actually SET, because loading an
     * existing invoice patches the supplier too — and clearing there would wipe
     * the receipts the invoice already names, on open, every time.
     */
    this.form
      .get('partnerId')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((partnerId) => {
        const previous = this.lastPartnerId;
        this.lastPartnerId = String(partnerId ?? '');
        if (!previous || previous === this.lastPartnerId) return;

        const control = this.form.get('goodsReceiptIds');
        if (control?.value?.length) control.setValue([]);
      });

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }

  private syncSnapshot(): void {
    this.snapshot.set({
      lines: this.lines.controls.map((group) => ({
        quantity: group.get('quantity')?.value ?? '',
        unitPrice: group.get('unitPrice')?.value ?? '',
      })),
      partnerId: String(this.form.get('partnerId')?.value ?? ''),
      currencyCode: String(this.form.get('currencyCode')?.value ?? ''),
      exchangeRate: this.form.get('exchangeRate')?.value ?? '',
      taxAmount: this.form.get('taxAmount')?.value ?? null,
    });
  }

  protected addLine(): void {
    this.lines.push(lineGroup(this.fb));
    this.syncSnapshot();
  }

  protected removeLine(index: number): void {
    // One line always remains: an invoice with none cannot be saved, and an
    // empty editor gives nothing to type into.
    if (this.lines.length <= 1) return;
    this.lines.removeAt(index);
    this.syncSnapshot();
  }
}
