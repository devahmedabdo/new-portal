import { Injectable, inject } from '@angular/core';
import { ListQuery, Paginated } from '@space-core-http';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/http/api.service';
import { Id, Uuid } from '../../../core/models/hd.models';
import {
  AddNotePayload,
  AddTaskPayload,
  CS_DEVICE_SLUG,
  CsAddBranchPayload,
  CsAccessGrant,
  CsAddDevicePayload,
  CsBill,
  CsClientAccount,
  CsClientAccountPayload,
  CsClientDetail,
  CsClientRow,
  CsDeviceType,
  CsFollowUpPayload,
  CsFranchisePayload,
  CsLogEntry,
  CsOpenTicketPayload,
  CsQueue,
  CsRenewPayload,
  CsReviewBillPayload,
  CsSubscription,
  CsSystem,
} from './customer-success.models';

/**
 * Customer success.
 *
 * Three identifiers are in play and none are interchangeable:
 *   register_id    addresses the GET sub-resources
 *   register_uuid  addresses the POST mutations on the client
 *   client uuid    addresses the account update, and comes from `account()`
 *
 * Every method below says which one it wants.
 */
@Injectable({ providedIn: 'root' })
export class CustomerSuccessApi {
  private readonly api = inject(ApiService);

  /** One of the three work queues — they share a row shape. */
  queue(queue: CsQueue, query?: ListQuery): Observable<Paginated<CsClientRow>> {
    return this.api.list<CsClientRow>(`customer-success/${queue}`, query);
  }

  /**
   * Free-text search across all clients, regardless of queue.
   *
   * A separate endpoint with its own parameter (`key`, not `search`), so it
   * cannot be folded into `queue()` — the legacy swapped endpoints too.
   */
  search(key: string): Observable<Paginated<CsClientRow>> {
    return this.api.list<CsClientRow>('customer-success/search', { search: key });
  }

  /** The 360 aggregate. `key` is the route id from a queue row. */
  detail(key: string): Observable<CsClientDetail> {
    return this.api.get<CsClientDetail>(`customer-success/service/${key}`);
  }

  /** Paginated activity log. Takes `register_id`. */
  logs(registerId: Id, query?: ListQuery): Observable<Paginated<CsLogEntry>> {
    return this.api.list<CsLogEntry>(`customer-success/service/logs/${registerId}`, query);
  }

  addNote(payload: AddNotePayload): Observable<CsLogEntry> {
    return this.api.post<CsLogEntry>('customer-success/add-note', payload);
  }

  addTask(payload: AddTaskPayload): Observable<CsLogEntry> {
    return this.api.post<CsLogEntry>('customer-success/add-task', payload);
  }

  /** Marks a task done. Takes the TASK id, not the client's. */
  endTask(taskId: Id): Observable<CsLogEntry> {
    return this.api.post<CsLogEntry>(`customer-success/end-task/${taskId}`, {});
  }

  /**
   * A one-time link into the client's own dashboard.
   *
   * 409 means the client has not switched support access on; the caller shows
   * that as an explanation rather than a failure.
   */
  requestAccess(registerUuid: Uuid): Observable<CsAccessGrant> {
    return this.api.post<CsAccessGrant>(`customer-success/request-access/${registerUuid}`, {});
  }

  /** The client's current plan and its chargeable lines. Takes `register_id`. */
  subscription(registerId: Id): Observable<CsSubscription> {
    return this.api.get<CsSubscription>(`customer-success/service/plan/${registerId}`);
  }

  /** Contact details — read by `register_id`... */
  account(registerId: Id): Observable<CsClientAccount> {
    return this.api.get<CsClientAccount>(`customer-success/service/client/${registerId}`);
  }

  /**
   * ...but written by the CLIENT uuid the read returned, not by `register_id`
   * and not by `register_uuid`. Passing the wrong one 404s.
   */
  updateAccount(
    clientUuid: Uuid,
    payload: CsClientAccountPayload,
  ): Observable<CsClientAccount> {
    return this.api.post<CsClientAccount>(
      `customer-success/service/client/${clientUuid}`,
      payload,
    );
  }

  /**
   * Reassign the account manager (مدير الحساب).
   *
   * Addressed by `register_uuid` — a third id on this module, and not the
   * client uuid `updateAccount` above wants. The response is the log entry
   * the change produced, which is why it lands straight in the timeline.
   */
  assignAccountManager(registerUuid: Uuid, accountantId: Id): Observable<CsLogEntry> {
    return this.api.post<CsLogEntry>(`customer-success/${registerUuid}/update`, {
      accountant_id: accountantId,
    });
  }

  // ----- services & devices ---------------------------------------------------------

  /** Modules, plan limits, branches and their devices. Takes `register_id`. */
  system(registerId: Id): Observable<CsSystem> {
    return this.api.get<CsSystem>(`customer-success/service/system/${registerId}`);
  }

  /**
   * Switch one plan module on or off.
   *
   * Addressed by the module's `alterable` key rather than its name — a module
   * without one is not switchable and the UI does not offer a toggle for it.
   */
  toggleService(registerUuid: Uuid, alterable: string): Observable<CsLogEntry> {
    return this.api.post<CsLogEntry>(
      `customer-success/trigger-service/${registerUuid}/${alterable}`,
      {},
    );
  }

  /**
   * Move a limit by one.
   *
   * Six endpoints share this shape, differing only in the resource and the
   * direction, so they are one call rather than six near-identical methods.
   * Devices carry a type segment; branches and franchises do not.
   */
  changeLimit(
    registerUuid: Uuid,
    resource: 'device' | 'branch' | 'franchise',
    direction: 'increase' | 'decrease',
    deviceType?: CsDeviceType,
  ): Observable<CsLogEntry> {
    const suffix = resource === 'device' && deviceType ? `/${CS_DEVICE_SLUG[deviceType]}` : '';
    return this.api.post<CsLogEntry>(
      `customer-success/${direction}-${resource}/${registerUuid}${suffix}`,
      {},
    );
  }

  /**
   * Register a device against a branch.
   *
   * The log entry comes back with the created device on `extra`, which is what
   * lets the caller place it in the right branch without refetching.
   */
  addDevice(registerUuid: Uuid, payload: CsAddDevicePayload): Observable<CsLogEntry> {
    return this.api.post<CsLogEntry>(`customer-success/add-device/${registerUuid}`, payload);
  }

  /** The device's own uuid goes in the BODY; the url addresses the tenant. */
  deleteDevice(registerUuid: Uuid, deviceUuid: Uuid): Observable<CsLogEntry> {
    return this.api.post<CsLogEntry>(`customer-success/delete-device/${registerUuid}`, {
      uuid: deviceUuid,
    });
  }

  addBranch(registerUuid: Uuid, payload: CsAddBranchPayload): Observable<CsLogEntry> {
    return this.api.post<CsLogEntry>(`customer-success/add-branch/${registerUuid}`, payload);
  }

  /** Note the endpoint's spelling: `delete-branch`, but `branche` in the legacy map. */
  deleteBranch(registerUuid: Uuid, branchUuid: Uuid): Observable<CsLogEntry> {
    return this.api.post<CsLogEntry>(`customer-success/delete-branch/${registerUuid}`, {
      uuid: branchUuid,
    });
  }

  // ----- actions --------------------------------------------------------------------

  /** Opens a ticket against this client. The only ticket-create path there is. */
  openTicket(registerUuid: Uuid, payload: CsOpenTicketPayload): Observable<CsLogEntry> {
    return this.api.post<CsLogEntry>(`customer-success/open-ticket/${registerUuid}`, payload);
  }

  /** Step one of attaching a franchise: sends a confirmation code to the owner. */
  attachFranchise(registerUuid: Uuid, payload: CsFranchisePayload): Observable<unknown> {
    return this.api.post(`customer-success/attach-franchise/${registerUuid}`, {
      ...payload,
      test: FRANCHISE_TEST_FLAG,
    });
  }

  /** Step two: the owner's code completes the link. */
  confirmFranchise(registerUuid: Uuid, payload: CsFranchisePayload): Observable<unknown> {
    return this.api.post(`customer-success/confirm-franchise/${registerUuid}`, {
      ...payload,
      test: FRANCHISE_TEST_FLAG,
    });
  }

  // ----- bills ----------------------------------------------------------------------

  /** Invoices for this client, paginated. Takes `register_id`. */
  bills(registerId: Id, query?: ListQuery): Observable<Paginated<CsBill>> {
    return this.api.list<CsBill>(`customer-success/service/bills/${registerId}`, query);
  }

  /**
   * Settle a bill that is sitting under review: paid, or not paid, with an
   * optional receipt.
   *
   * Sent as multipart when a receipt is attached, so the file reaches our own
   * API rather than being PUT to BunnyCDN from the browser with a storage key
   * compiled into the bundle — which is what the legacy did. Without a file it
   * stays a plain JSON post, exactly as before.
   */
  reviewBill(billUuid: Uuid, payload: CsReviewBillPayload): Observable<unknown> {
    const body = payload.receipt
      ? formData({ status: String(payload.status), receipt: payload.receipt })
      : { status: payload.status };

    return this.api.post(`customer-success/review-bill/${billUuid}`, body);
  }

  // ----- renew / follow-up ------------------------------------------------------------

  /**
   * Renew or upgrade the subscription.
   *
   * Sent as multipart, because the receipt is an actual file. The legacy put
   * the file on BunnyCDN itself — using a storage write key compiled into the
   * client bundle — and posted the resulting url as a plain JSON string. The
   * key is not being carried over, so the file goes to our own API and the
   * server decides where it lands.
   *
   * `HttpClient` sets the multipart boundary itself for a `FormData` body, and
   * no interceptor here forces a `Content-Type`, so nothing else is needed.
   */
  renew(payload: CsRenewPayload): Observable<CsLogEntry> {
    return this.api.post<CsLogEntry>('customer-success/upgrade', toRenewForm(payload));
  }

  /** Record the outcome of a routine check-in. Takes `register_id`. */
  completeFollowUp(payload: CsFollowUpPayload): Observable<CsLogEntry> {
    return this.api.post<CsLogEntry>('customer-success/continue-period', payload);
  }
}

/**
 * The renewal as `FormData`.
 *
 * `limits` is a nested object, which multipart has no native notion of, so it
 * is flattened into the bracket notation Laravel parses back into an array —
 * `limits[pos][count]=2`. Booleans and numbers become strings on the way out,
 * which is what a form post always does.
 */
function toRenewForm(payload: CsRenewPayload): FormData {
  const form = new FormData();

  form.append('register_id', payload.register_id);
  form.append('from', payload.from);
  form.append('to', payload.to);
  form.append('plan_id', String(payload.plan_id));
  form.append('total', String(payload.total));
  form.append('comment', payload.comment ?? '');

  for (const [module, limit] of Object.entries(payload.limits)) {
    form.append(`limits[${module}][id]`, String(limit.id));
    form.append(`limits[${module}][count]`, String(limit.count));
    form.append(`limits[${module}][amount]`, String(limit.amount));
  }

  // Omitted entirely when absent: an empty string would reach the server as a
  // present-but-blank field rather than as "no receipt".
  if (payload.receipt) form.append('receipt', payload.receipt, payload.receipt.name);

  return form;
}

/** A flat `FormData`. Files keep their filename; everything else is stringified. */
function formData(fields: Record<string, string | File>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value instanceof File) form.append(key, value, value.name);
    else form.append(key, value);
  }
  return form;
}

/**
 * The `test` flag both franchise endpoints carry.
 *
 * The legacy sent `test: true` hardcoded on both calls, and the UI that
 * reached them was unreachable — every card on the actions screen opened the
 * ticket form, so the franchise flow was never exercised. That pairing reads
 * as work left mid-development, and nobody here knows whether the flag means
 * "dry run".
 *
 * It is preserved because the two possible mistakes are not symmetric: keeping
 * a dry-run flag makes the button do nothing, while dropping one that was real
 * silently links two companies' data. Confirm the flag's meaning against the
 * API before trusting this flow, then flip this constant.
 */
const FRANCHISE_TEST_FLAG = true;
