import { Injectable, inject } from '@angular/core';

import { NotificationCenterService } from './notification-center.service';

/** What the gateway pushes, and the pair that asks for it. See the ERP gateway. */
const DOCUMENT_CHANGED = 'document:changed';
const WATCH = 'documents:watch';
const UNWATCH = 'documents:unwatch';

/**
 * The kinds of document a page can watch.
 *
 * The server's permission module names, because the gateway authorises a watch
 * against `<type>:view` — a type it does not recognise is refused, silently.
 */
export type LiveDocumentType =
  | 'erp_stock_movements'
  | 'erp_stock_lots'
  | 'erp_purchase_orders'
  | 'erp_goods_receipts'
  | 'erp_production_orders'
  | 'erp_production_runs'
  | 'erp_cutting_orders'
  | 'erp_sales_orders'
  | 'erp_delivery_notes'
  | 'erp_sales_returns'
  | 'erp_purchase_invoices'
  | 'erp_treasury_transfers'
  // The work order: the fitter doing it and whoever is waiting for the machine
  // back are often on the same page at once.
  | 'erp_maintenance_orders';

/** What happened to a document. Never the document itself — a page re-reads it. */
export type DocumentAction =
  | 'updated'
  | 'posted'
  | 'reversed'
  | 'cancelled'
  | 'approved'
  | 'released'
  | 'deleted'
  | 'restored'
  | 'settled'
  | 'changed';

export interface DocumentChangedEvent {
  type: LiveDocumentType;
  id: string;
  action: DocumentAction;
  /** The document's lifecycle status after the change, when it has one. */
  status?: string | null;
  /** The login that caused it. Absent when a background job did. */
  by?: string | null;
  /** The browser tab whose request caused it — see `CLIENT_ID`. */
  origin?: string | null;
  at: string;
}

/**
 * Hear about one document while a page is open on it.
 *
 * ## It does not open a connection
 *
 * Section 27 — one socket for the whole app. This rides the notification
 * connection through `listen` and a payload-keyed `join`, so a PC with six
 * document tabs open holds one socket and six rooms, not six sockets.
 *
 * ## The room is re-joined on every reconnect
 *
 * Membership lives on the server and dies with the connection; the notification
 * service replays every held join on `connect`. A page left open across a
 * dropped switch keeps updating afterwards, which is the case that matters —
 * nobody notices a page that silently stopped listening.
 */
@Injectable({ providedIn: 'root' })
export class DocumentLiveService {
  private readonly notifications = inject(NotificationCenterService);

  /** Start hearing about `type`/`id`. Call the returned function to stop. */
  watch(
    type: LiveDocumentType,
    id: string,
    handler: (event: DocumentChangedEvent) => void,
  ): () => void {
    const target = String(id).toLowerCase();

    // Make sure there IS a connection — the bell may not be on this page.
    this.notifications.start();

    const releaseListen = this.notifications.listen<DocumentChangedEvent>(
      DOCUMENT_CHANGED,
      (event) => {
        // One listener per page, many documents on the wire: filter to ours.
        if (event?.type === type && String(event.id).toLowerCase() === target) {
          handler(event);
        }
      },
    );
    const releaseJoin = this.notifications.join(WATCH, UNWATCH, { type, id: target });

    let released = false;
    return () => {
      if (released) return;
      released = true;
      releaseListen();
      releaseJoin();
    };
  }
}
