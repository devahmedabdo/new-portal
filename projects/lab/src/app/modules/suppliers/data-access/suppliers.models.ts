import { EntityStatus, ObjectId, SoftDeletable } from '../../../core/models/lis.models';

/**
 * The supplier directory (`/suppliers`) — who the laboratory buys from. See the
 * backend's `modules/accounting/suppliers/FRONTEND.md`.
 *
 * A directory, not a ledger: no orders and no balance of its own. What was
 * spent with a supplier is worked out from its expenses, and what is still owed
 * to it from its BILLS (`modules/accounting/supplier-bills`) — both in
 * `GET /suppliers/:id/summary`.
 *
 * ONE name, never `{ ar, en }`. Names are matched trimmed, spaces collapsed and
 * case ignored; two live suppliers never share one (422 at `name`), nor a VAT
 * number (422 at `taxNumber`). The code is unique among ALL suppliers, deleted
 * ones included (422 at `code`).
 */
export interface SupplierRow extends SoftDeletable {
  /** Generated as `SUP-00001` when left blank; upper-cased. */
  code: string;
  name: string;
  contactPerson?: string | null;
  phone?: string | null;
  email?: string | null;
  /** The VAT registration number — stored without spaces, upper-cased. */
  taxNumber?: string | null;
  commercialRegister?: string | null;
  address?: string | null;
  notes?: string | null;
  /**
   * Retired when false: still readable and still on every expense that names
   * it, but the lookup stops offering it and a NEW expense link is refused.
   */
  isActive: boolean;
  /** Set on a soft-deleted row (`/suppliers/deleted`). */
  deletedAt?: string | null;
}

/**
 * `POST /suppliers`, `PATCH /suppliers/:id`.
 *
 * **`''` clears a field, `null` does not.** The API folds a `null` to "not
 * sent" before validation, so an emptied field is sent as an empty string. A
 * blank `code` is left out: it is generated on create and ignored on an edit.
 */
export interface SupplierPayload {
  name: string;
  code?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  taxNumber?: string;
  commercialRegister?: string;
  address?: string;
  notes?: string;
  isActive?: boolean;
}

/** `GET /suppliers/lookup` — live, ACTIVE suppliers by name, max 50. */
export interface SupplierLookupItem {
  _id: ObjectId;
  label: string;
  name: string;
  code: string;
  /** Absent when never set, `null` once cleared. */
  phone?: string | null;
  taxNumber?: string | null;
}

/**
 * The supplier as an expense row carries it: populated WHATEVER its state, so a
 * retired or deleted supplier still names the expenses that paid it.
 */
export interface SupplierRef {
  _id: ObjectId;
  name: string;
  code?: string;
  isActive?: boolean;
  /** `deleted` for a supplier deleted since the expense was recorded. */
  status?: EntityStatus;
}

/** One category's share of what was spent with the supplier — largest first. */
export interface SupplierSummaryCategory {
  /** `null` for expenses filed under no category the server can name. */
  category: ObjectId | null;
  /** Kept even for a category deleted since. */
  name: string | null;
  code: string | null;
  count: number;
  total: number;
}

/**
 * `GET /suppliers/:id/summary?from=&to=` — needs `suppliers:view` AND
 * `expenses:view`, since the figures are expenses.
 *
 * It counts exactly the expenses the daily closing counts: every one not
 * soft-deleted. `total` is to the cent — never add the categories up.
 */
export interface SupplierSummary {
  /**
   * What is still OWED to it, now, over its supplier bills — not cut to the
   * window. Absent from an API older than the bills.
   */
  bills?: {
    count: number;
    billed: number;
    paid: number;
    remaining: number;
    open: number;
    overdue: number;
    nextDue: string | null;
  };
  supplier: { _id: ObjectId; code: string; name: string; isActive: boolean };
  /** Start of the first day; `null` when no window was asked for. */
  from: string | null;
  /** Last millisecond of the last day; `null` when no window was asked for. */
  to: string | null;
  count: number;
  total: number;
  /** The latest `expenseDate` counted; `null` when there were none. */
  lastExpenseDate: string | null;
  categories: SupplierSummaryCategory[];
}

/** A summary window as whole business days, `yyyy-MM-dd`. Both ends optional. */
export interface SupplierPeriod {
  from?: string | null;
  to?: string | null;
}

/** Where a supplier stands: in use, retired, or deleted since. */
export type SupplierState = 'active' | 'inactive' | 'deleted';

export function supplierState(
  supplier: Pick<SupplierRef, 'isActive' | 'status'> | null | undefined,
): SupplierState {
  if (supplier?.status === 'deleted') return 'deleted';
  return supplier?.isActive === false ? 'inactive' : 'active';
}

/**
 * A supplier name folded for matching — the backend's `supplierNameKey()`
 * (`libs/shared/src/accounting/schemas/supplier.schema.ts`) exactly: trimmed,
 * runs of spaces made one, lower-cased. Deliberately no more than that, as
 * there: no "Co." stripping, no folding of Arabic letter forms.
 */
export function supplierNameKey(name: string | null | undefined): string {
  return String(name ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('en');
}

/** The populated supplier on a row, or null when the row names none (or only an id). */
export function supplierOf(value: ObjectId | SupplierRef | null | undefined): SupplierRef | null {
  return value && typeof value === 'object' ? value : null;
}
