import { FormArray, FormGroup, NonNullableFormBuilder, Validators } from '@angular/forms';
import { Observable, catchError, concat, map, of, switchMap, toArray } from 'rxjs';

import { DiscountType, PaymentMethod } from '../../../core/models/lis.enums';
import { ObjectId } from '../../../core/models/lis.models';
import { InvoicesApi, PaymentsApi } from '../../accounting/data-access/accounting.api';
import { refId } from '../../accounting/data-access/accounting.models';

/**
 * The money side of a visit, filled in on the visit form itself: the discount,
 * and what the patient paid — one line per method, so part cash and part card
 * is two lines, exactly as the server records a split payment.
 *
 * None of it is part of the visit. The invoice is created with the visit, so
 * these are applied to it AFTER the visit saves: the discount first (it changes
 * what is owed), then each payment. See `settleBilling`.
 */
export interface BillingValue {
  discountType: DiscountType;
  discountValue: number | null;
  payments: PaymentLineValue[];
}

export interface PaymentLineValue {
  amount: number | null;
  method: PaymentMethod;
  reference: string;
}

export function paymentLine(fb: NonNullableFormBuilder, amount: number | null = null): FormGroup {
  return fb.group({
    amount: fb.control<number | null>(amount, [Validators.min(0)]),
    method: fb.control<PaymentMethod>('cash'),
    reference: fb.control(''),
  });
}

export function billingGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    discountType: fb.control<DiscountType>('fixed'),
    discountValue: fb.control<number | null>(null, [Validators.min(0)]),
    payments: fb.array([paymentLine(fb)]),
  });
}

export const paymentLines = (billing: FormGroup) => billing.get('payments') as FormArray<FormGroup>;

/** The figures the account panel shows while it is being filled in. */
export interface BillingPreview {
  subtotal: number;
  discount: number;
  /** Tax on the invoice after the discount; 0 while the lab has tax off. */
  tax: number;
  insuranceCoverage: number;
  /** What the patient owes once the discount and the coverage are taken off, tax included. */
  patientShare: number;
  /** Paid on an earlier save — an existing visit's invoice. */
  alreadyPaid: number;
  /** The lines on the form now. */
  payingNow: number;
  /** Negative when more is being paid than is owed. */
  remaining: number;
}

/** The server's figures the panel starts from: a quote, an invoice, or a discount preview. */
export interface BillingBase {
  subtotal: number;
  discountAmount?: number;
  taxAmount?: number;
  insuranceCoverage: number;
  patientShare: number;
  paidAmount?: number;
}

/**
 * The discount typed on the panel, as the server takes it — or null when there
 * is none to send. A percentage over 100 is null too: the panel refuses it
 * itself, and a quote of it would only show a figure nobody can save.
 */
export function typedDiscount(
  billing: Partial<BillingValue> | null | undefined,
): { discountType: DiscountType; discountValue: number } | null {
  const value = Number(billing?.discountValue) || 0;
  if (value <= 0) return null;
  const discountType = billing?.discountType ?? 'fixed';
  if (discountType === 'percentage' && value > 100) return null;
  return { discountType, discountValue: value };
}

/**
 * The panel's figures: what is owed comes off the SERVER — the quote on a new
 * visit, the invoice (or its discount preview) on an existing one — and only the
 * payment lines are added up here.
 *
 * This used to take the discount off the patient's share itself. With tax on
 * that is wrong: a discount lowers the value each line is taxed on, so the
 * share falls by the discount AND the tax on it, less the part the insurer was
 * never covering. Only `computeInvoice` knows, so the discount is sent to it
 * (`typedDiscount`) and its answer is what arrives here as `base`.
 */
export function billingPreview(
  base: BillingBase,
  billing: Partial<BillingValue> | null | undefined,
): BillingPreview {
  const patientShare = base.patientShare ?? 0;
  const alreadyPaid = base.paidAmount ?? 0;
  const payingNow = (billing?.payments ?? []).reduce((sum, line) => sum + (Number(line?.amount) || 0), 0);
  return {
    subtotal: base.subtotal ?? 0,
    discount: base.discountAmount ?? 0,
    tax: base.taxAmount ?? 0,
    insuranceCoverage: base.insuranceCoverage ?? 0,
    patientShare,
    alreadyPaid,
    payingNow,
    // Rounded to the piastre, as the server rounds what it stores: 0.1 + 0.2
    // must not read as an overpayment of 0.00000000000000004. `|| 0` folds the
    // -0 that rounding a hair below zero leaves.
    remaining: Math.round((patientShare - alreadyPaid - payingNow) * 100) / 100 || 0,
  };
}

/**
 * Applies the account panel to the visit's invoice once the visit is saved:
 * the discount, then each payment line with an amount, in that order.
 *
 * Never fails the save. The visit is already stored by the time this runs, so
 * reporting a refused payment as a failed SAVE would invite a second press —
 * and on a new visit, a second visit. A refusal (the day is closed, the invoice
 * was paid meanwhile) is reported through `onFailure` and the save stands; the
 * payment can be taken from the visit afterwards.
 */
export function settleBilling(
  apis: { invoices: InvoicesApi; payments: PaymentsApi },
  /** `invoice` as the visit carries it — populated, or a bare id on an older row. */
  target: { visitId: ObjectId; invoice?: ObjectId | { _id: ObjectId } | null },
  billing: BillingValue | null | undefined,
  onFailure: (error: unknown) => void,
): Observable<unknown> {
  const value = Number(billing?.discountValue) || 0;
  const discount = value > 0 ? { discountType: billing!.discountType, discountValue: value } : null;
  const lines = (billing?.payments ?? []).filter((line) => (Number(line.amount) || 0) > 0);
  if (!discount && !lines.length) return of(null);

  // The create response names its invoice; an older row may not, so look it up.
  const known = refId(target.invoice);
  const invoiceId$: Observable<ObjectId | null> = known
    ? of(known)
    : apis.invoices
        .list({ columns: { visit: target.visitId } })
        .pipe(map((page) => page?.items?.[0]?._id ?? null));

  return invoiceId$.pipe(
    switchMap((invoiceId) => {
      if (!invoiceId) throw new Error('no invoice');
      const steps: Observable<unknown>[] = [
        ...(discount ? [apis.invoices.applyDiscount(invoiceId, discount)] : []),
        ...lines.map((line) =>
          apis.payments.create({
            invoice: invoiceId,
            amount: Number(line.amount),
            method: line.method,
            // Left out when blank: the schema is `z.string().optional()`, so
            // `null` is a 422 — which is how every unreferenced payment failed.
            ...(line.reference?.trim() ? { reference: line.reference.trim() } : {}),
          }),
        ),
      ];
      return concat(...steps).pipe(toArray());
    }),
    catchError((error: unknown) => {
      onFailure(error);
      return of(null);
    }),
  );
}
