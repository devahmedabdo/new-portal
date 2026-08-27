import { Injectable, inject } from '@angular/core';
import { ListQuery, Paginated } from '@space-core-http';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/http/api.service';
import { Uuid } from '../../../core/models/hd.models';
import { ResendPayload, SalesRequestPayload, SalesRequestRow } from './sales.models';

/**
 * Sales requests.
 *
 * The write surface is verbs rather than REST — `store`, `certify`, `cancel`,
 * `resend` — because a request is a workflow, not a record you edit. There is
 * no update endpoint, so a mistake is cancelled and re-raised.
 */
@Injectable({ providedIn: 'root' })
export class SalesApi {
  private readonly api = inject(ApiService);

  list(query?: ListQuery): Observable<Paginated<SalesRequestRow>> {
    return this.api.list<SalesRequestRow>('requests/list', query);
  }

  get(uuid: Uuid): Observable<SalesRequestRow> {
    return this.api.get<SalesRequestRow>(`requests/${uuid}`);
  }

  create(payload: SalesRequestPayload): Observable<SalesRequestRow> {
    return this.api.post<SalesRequestRow>('requests/store', toRequestForm(payload));
  }

  /** اعتماد — approve a request so the client can activate. */
  certify(uuid: Uuid): Observable<unknown> {
    return this.api.post(`requests/certify/${uuid}`, {});
  }

  cancel(uuid: Uuid): Observable<unknown> {
    return this.api.post(`requests/cancel/${uuid}`, {});
  }

  /** Re-send the activation email, optionally to a corrected address. */
  resend(uuid: Uuid, payload: ResendPayload): Observable<unknown> {
    return this.api.post(`requests/resend/${uuid}`, payload);
  }
}

/**
 * The request as `FormData`.
 *
 * Multipart rather than JSON because the receipt is a real file and has to
 * travel in the same body as the rest of the form. `features` is a map, which
 * multipart has no native notion of, so it goes out in the bracket notation
 * Laravel parses back into an array — the same shape
 * `customer-success/upgrade` already sends its `limits` in.
 *
 * Empty optionals are omitted rather than sent blank: a field that is absent
 * and one that is present-but-empty are different things to the validator.
 */
function toRequestForm(payload: SalesRequestPayload): FormData {
  const form = new FormData();

  // Bracket notation is how multipart carries a nested object, and it is what
  // the API validates against: `client.name` server-side is `client[name]` here.
  form.append('client[name]', payload.client.name);
  form.append('client[email]', payload.client.email);
  form.append('client[phone]', payload.client.phone);

  form.append('trade_name', payload.trade_name);
  form.append('city', payload.city);
  form.append('send_lang', payload.send_lang);
  form.append('total', String(payload.total));
  // A boolean has to be spelled out; PHP reads "false" as truthy otherwise.
  form.append('is_paid', payload.is_paid ? '1' : '0');

  if (payload.activity_id !== null) form.append('activity_id', String(payload.activity_id));
  if (payload.plan_id !== null) form.append('plan_id', String(payload.plan_id));
  if (payload.tax_number) form.append('tax_number', payload.tax_number);
  if (payload.referral_code) form.append('referral_code', payload.referral_code);
  if (payload.note) form.append('note', payload.note);
  if (payload.expire_date) form.append('expire_date', payload.expire_date);

  // `limits` is a map of objects, which multipart has no notion of, so each
  // leaf goes out in the bracket notation Laravel parses back into an array:
  // `limits[KDS_SYSTEM][count]=2`.
  for (const [module, limit] of Object.entries(payload.limits)) {
    form.append(`limits[${module}][id]`, String(limit.id));
    form.append(`limits[${module}][count]`, String(limit.count));
    form.append(`limits[${module}][amount]`, String(limit.amount));
  }

  if (payload.receipt) form.append('receipt', payload.receipt, payload.receipt.name);

  return form;
}
