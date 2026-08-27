import { Injectable, inject } from '@angular/core';
import { ListQuery, Paginated } from '@space-core-http';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/http/api.service';
import { Uuid } from '../../../core/models/hd.models';
import { TicketDetail, TicketLog, TicketRow, TicketUpdatePayload } from './tickets.models';

/**
 * Tickets transport.
 *
 * There is no create endpoint here on purpose: a ticket is opened from the
 * customer-success area (`POST customer-success/open-ticket/{register_uuid}`),
 * so this client is read-plus-comment only.
 */
@Injectable({ providedIn: 'root' })
export class TicketsApi {
  private readonly api = inject(ApiService);

  list(query?: ListQuery): Observable<Paginated<TicketRow>> {
    return this.api.list<TicketRow>('tickets/list', query);
  }

  get(uuid: Uuid): Observable<TicketDetail> {
    return this.api.get<TicketDetail>(`tickets/show/${uuid}`);
  }

  /**
   * Add a comment and/or change status, priority or assignees. Returns the log
   * entries the change produced, newest last.
   */
  update(uuid: Uuid, payload: TicketUpdatePayload): Observable<TicketLog[]> {
    return this.api.post<TicketLog[]>(`tickets/comment/${uuid}`, payload);
  }
}
