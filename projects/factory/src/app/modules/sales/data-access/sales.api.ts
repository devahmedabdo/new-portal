import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';

import { ListQuery } from '@space/core-http';
import { ErpResource } from '../../../core/services/erp-resource';
import { ObjectId } from '../../../core/models/erp.models';
import {
  DeliveryNoteEnums,
  DeliveryNotePayload,
  DeliveryNoteRow,
  OrderCandidates,
  OrderRequirement,
  ProductSpecEnums,
  ProductSpecPayload,
  ProductSpecRow,
  SalesOrderEnums,
  SalesOrderPayload,
  SalesOrderRow,
  SalesReturnEnums,
  SalesReturnPayload,
  SalesReturnRow,
  SpecEvaluation,
} from './sales.models';

/** Customer specifications — `apps/erp/src/modules/sales/product-specs`. */
@Injectable({ providedIn: 'root' })
export class ProductSpecsApi extends ErpResource<
  ProductSpecRow,
  ProductSpecPayload
> {
  static readonly PATH = 'product-specs';
  readonly path = ProductSpecsApi.PATH;

  enums(): Observable<ProductSpecEnums> {
    return this.api.get<ProductSpecEnums>(`${this.path}/enums`);
  }

  /**
   * The version in force on a date.
   *
   * `null` when there is none — the first order from a new customer is routinely
   * placed before anybody writes the spec down, so this is not an error.
   */
  activeFor(
    partnerId: ObjectId,
    itemId: ObjectId,
    on?: string,
  ): Observable<ProductSpecRow | null> {
    const date = on ? `&on=${on}` : '';
    return this.api.get<ProductSpecRow | null>(
      `${this.path}/active?partnerId=${partnerId}&itemId=${itemId}${date}`,
    );
  }

  /** Every version for one customer/item pair — the renegotiation history. */
  versions(partnerId: ObjectId, itemId: ObjectId): Observable<ProductSpecRow[]> {
    return this.api.get<ProductSpecRow[]>(
      `${this.path}/versions?partnerId=${partnerId}&itemId=${itemId}`,
    );
  }

  /**
   * Would this reel satisfy this customer? Writes nothing.
   *
   * Judged against the LABORATORY's latest completed inspection, so a parameter
   * nobody ran comes back `not_measured` rather than as a pass or a fail.
   */
  evaluate(id: ObjectId, lotId: ObjectId): Observable<SpecEvaluation> {
    return this.api.get<SpecEvaluation>(
      `${this.path}/${id}/evaluate?lotId=${lotId}`,
    );
  }

  /** Puts it into force. Open-ended is a succession; bounded is an insertion. */
  activate(
    id: ObjectId,
    body: { effectiveFrom?: string; effectiveTo?: string } = {},
  ): Observable<ProductSpecRow> {
    return this.api.post<ProductSpecRow>(`${this.path}/${id}/activate`, body);
  }

  /** Copies it into a new draft — the supported way to change one. */
  newVersion(id: ObjectId): Observable<ProductSpecRow> {
    return this.api.post<ProductSpecRow>(`${this.path}/${id}/new-version`, {});
  }
}

/** Sales orders — `apps/erp/src/modules/sales/sales-orders`. */
@Injectable({ providedIn: 'root' })
export class SalesOrdersApi extends ErpResource<
  SalesOrderRow,
  SalesOrderPayload
> {
  static readonly PATH = 'sales-orders';
  readonly path = SalesOrdersApi.PATH;

  enums(): Observable<SalesOrderEnums> {
    return this.api.get<SalesOrderEnums>(`${this.path}/enums`);
  }

  /**
   * What still has to be found or made, per line.
   *
   * Nothing here is stored: an order moves no stock, which is exactly what makes
   * the comparison always current.
   */
  requirement(id: ObjectId): Observable<OrderRequirement> {
    return this.api.get<OrderRequirement>(`${this.path}/${id}/requirement`);
  }

  /**
   * Which reels could serve one line.
   *
   * Judged against the customer's specification, never filtered by it — a reel
   * that fails a non-critical tolerance is a conversation, and hiding it would
   * leave the clerk wondering where the stock went.
   */
  candidates(id: ObjectId, lineIndex: number): Observable<OrderCandidates> {
    return this.api.get<OrderCandidates>(
      `${this.path}/${id}/candidates?lineIndex=${lineIndex}`,
    );
  }

  /** Commits the factory to a price and a date, and opens it to shipping. */
  approve(id: ObjectId): Observable<SalesOrderRow> {
    return this.api.post<SalesOrderRow>(`${this.path}/${id}/approve`, {});
  }

  /** Refused once anything has shipped against it. */
  cancel(id: ObjectId, reason?: string): Observable<SalesOrderRow> {
    return this.api.post<SalesOrderRow>(`${this.path}/${id}/cancel`, { reason });
  }

  /**
   * Rebuilds the delivered totals from the posted documents.
   *
   * Idempotent, and it repairs a gap — which is the whole reason the figure is
   * derived rather than incremented.
   */
  recalculate(id: ObjectId): Observable<SalesOrderRow> {
    return this.api.post<SalesOrderRow>(`${this.path}/${id}/recalculate`, {});
  }
}

/** Despatch notes — `apps/erp/src/modules/sales/delivery-notes`. */
@Injectable({ providedIn: 'root' })
export class DeliveryNotesApi extends ErpResource<
  DeliveryNoteRow,
  DeliveryNotePayload
> {
  static readonly PATH = 'delivery-notes';
  readonly path = DeliveryNotesApi.PATH;

  enums(): Observable<DeliveryNoteEnums> {
    return this.api.get<DeliveryNoteEnums>(`${this.path}/enums`);
  }

  /** Every note against one order — its despatch history. */
  forOrder(orderId: ObjectId): Observable<DeliveryNoteRow[]> {
    return this.api.get<DeliveryNoteRow[]>(`${this.path}/for-order/${orderId}`);
  }

  /** Where a reel went — the hop that closes the trace at the customer. */
  forLot(lotId: ObjectId): Observable<DeliveryNoteRow[]> {
    return this.api.get<DeliveryNoteRow[]>(`${this.path}/for-lot/${lotId}`);
  }

  /** The stock leaves. This is where phase 5's quality gate can refuse a lot. */
  post(id: ObjectId): Observable<DeliveryNoteRow> {
    return this.api.post<DeliveryNoteRow>(`${this.path}/${id}/post`, {});
  }

  /** Refused while a posted return stands against the note. */
  reverse(id: ObjectId): Observable<DeliveryNoteRow> {
    return this.api.post<DeliveryNoteRow>(`${this.path}/${id}/reverse`, {});
  }
}

/** Sales returns — `apps/erp/src/modules/sales/sales-returns`. */
@Injectable({ providedIn: 'root' })
export class SalesReturnsApi extends ErpResource<
  SalesReturnRow,
  SalesReturnPayload
> {
  static readonly PATH = 'sales-returns';
  readonly path = SalesReturnsApi.PATH;

  enums(): Observable<SalesReturnEnums> {
    return this.api.get<SalesReturnEnums>(`${this.path}/enums`);
  }

  /** Every return against one shipment. */
  forDeliveryNote(noteId: ObjectId): Observable<SalesReturnRow[]> {
    return this.api.get<SalesReturnRow[]>(
      `${this.path}/for-delivery-note/${noteId}`,
    );
  }

  /** Takes the paper back in — and, on `scrap`, writes it off in a second move. */
  post(id: ObjectId): Observable<SalesReturnRow> {
    return this.api.post<SalesReturnRow>(`${this.path}/${id}/post`, {});
  }

  reverse(id: ObjectId): Observable<SalesReturnRow> {
    return this.api.post<SalesReturnRow>(`${this.path}/${id}/reverse`, {});
  }
}

/*
 * The restore queue's shape: the shared screen renders `code` + `name`.
 *
 * The journal's adapter again — one field mapped for one consumer, so the
 * generic screen needs no knowledge of any of these entities.
 */

@Injectable({ providedIn: 'root' })
export class ProductSpecsDeletedApi extends ProductSpecsApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          name: `${(row as any).partner?.name ?? ''} · v${row.version}`.trim(),
        })),
      })),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class SalesOrdersDeletedApi extends SalesOrdersApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          name: (row as any).partner?.name ?? row.code,
        })),
      })),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class DeliveryNotesDeletedApi extends DeliveryNotesApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          name: (row as any).partner?.name ?? row.code,
        })),
      })),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class SalesReturnsDeletedApi extends SalesReturnsApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        // The REASON, not the customer: a deleted return is recognised by what
        // went wrong, which is the only thing that distinguishes two of them.
        items: page.items.map((row) => ({ ...row, name: row.reason })),
      })),
    );
  }
}
