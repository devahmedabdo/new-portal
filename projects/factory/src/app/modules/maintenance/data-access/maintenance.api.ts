import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';

import { ListQuery } from '@space/core-http';
import { ErpResource } from '../../../core/services/erp-resource';
import { ObjectId } from '../../../core/models/erp.models';
import { ApiService } from '../../../core/services/api.service';
import {
  CompleteMaintenancePayload,
  DowntimeEventPayload,
  DowntimeEventRow,
  DowntimeReasonPayload,
  DowntimeReasonRow,
  MaintenanceOrderPayload,
  MaintenanceOrderRow,
  MaintenanceSummaryReport,
  OpenDowntimeRow,
  ParetoReport,
  UtilisationReport,
} from './maintenance.models';

/** The catalogue — `apps/erp/src/modules/maintenance/downtime-reasons`. */
@Injectable({ providedIn: 'root' })
export class DowntimeReasonsApi extends ErpResource<
  DowntimeReasonRow,
  DowntimeReasonPayload
> {
  static readonly PATH = 'downtime-reasons';
  readonly path = DowntimeReasonsApi.PATH;

  enums(): Observable<{ categories: string[] }> {
    return this.api.get<{ categories: string[] }>(`${this.path}/enums`);
  }
}

/** Stoppages — `apps/erp/src/modules/maintenance/downtime-events`. */
@Injectable({ providedIn: 'root' })
export class DowntimeEventsApi extends ErpResource<
  DowntimeEventRow,
  DowntimeEventPayload
> {
  static readonly PATH = 'downtime-events';
  readonly path = DowntimeEventsApi.PATH;

  /**
   * What is down right now.
   *
   * Not a filtered `list()`: it is a plain array with a live `elapsedMinutes`
   * the server computes per request, and it answers a question about the
   * present rather than about a window.
   */
  open(): Observable<OpenDowntimeRow[]> {
    return this.api.get<OpenDowntimeRow[]>(`${this.path}/open`);
  }

  /**
   * The machine is running again.
   *
   * `endedAt` is optional and defaults to now server-side — the operator presses
   * the button as the machine restarts, and asking them to key the time they are
   * standing in is how the field gets filled in wrong.
   */
  close(
    id: ObjectId,
    body: { endedAt?: string; notes?: string } = {},
  ): Observable<DowntimeEventRow> {
    return this.api.post<DowntimeEventRow>(`${this.path}/${id}/close`, body);
  }
}

/** Work orders — `apps/erp/src/modules/maintenance/maintenance-orders`. */
@Injectable({ providedIn: 'root' })
export class MaintenanceOrdersApi extends ErpResource<
  MaintenanceOrderRow,
  MaintenanceOrderPayload
> {
  static readonly PATH = 'maintenance-orders';
  readonly path = MaintenanceOrdersApi.PATH;

  enums(): Observable<{
    types: string[];
    priorities: string[];
    statuses: string[];
  }> {
    return this.api.get<{
      types: string[];
      priorities: string[];
      statuses: string[];
    }>(`${this.path}/enums`);
  }

  /**
   * The commit point: the parts leave the store and the order closes.
   *
   * Needs `approve`, not `update` — whoever raises a work order is routinely not
   * whoever signs off that it was done, and this is the call that moves stock
   * and (with auto-posting on) writes to the books.
   */
  complete(
    id: ObjectId,
    body: CompleteMaintenancePayload = {},
  ): Observable<MaintenanceOrderRow> {
    return this.api.post<MaintenanceOrderRow>(`${this.path}/${id}/complete`, body);
  }

  /** Refused once parts have been issued, and on a completed order. */
  cancel(id: ObjectId, notes?: string): Observable<MaintenanceOrderRow> {
    return this.api.post<MaintenanceOrderRow>(`${this.path}/${id}/cancel`, {
      ...(notes ? { notes } : {}),
    });
  }
}

/**
 * Every report takes the same window.
 *
 * `from` and `to` are REQUIRED by the server: an open `from` would scan every
 * stoppage the factory has ever had on the screen's first load, and a `to`
 * defaulting to now gives a different answer each time the same report is run.
 */
export interface ReportQuery {
  from: string;
  to: string;
  machineId?: ObjectId;
  productionLineId?: ObjectId;
}

/**
 * The three reports.
 *
 * Not an `ErpResource`: there is no collection behind them, only aggregations —
 * so no list, no lookup, no soft delete.
 */
@Injectable({ providedIn: 'root' })
export class MaintenanceReportsApi {
  private readonly api = inject(ApiService);
  private readonly path = 'maintenance-reports';

  /**
   * Availability, utilisation, lost production and cost per machine.
   *
   * Both ends of the window are REQUIRED by the server: an open `from` would
   * scan every stoppage the factory has ever had, and a `to` defaulting to now
   * gives a different answer each time the same report is run.
   */
  utilisation(query: ReportQuery): Observable<UtilisationReport> {
    return this.api.get<UtilisationReport>(
      `${this.path}/utilisation${this.query(query)}`,
    );
  }

  /** What stops the factory, worst first. Shares sum to 1. */
  pareto(query: ReportQuery): Observable<ParetoReport> {
    return this.api.get<ParetoReport>(
      `${this.path}/downtime-pareto${this.query(query)}`,
    );
  }

  /** What the workshop did and what it cost, split by why. */
  summary(query: ReportQuery): Observable<MaintenanceSummaryReport> {
    return this.api.get<MaintenanceSummaryReport>(
      `${this.path}/maintenance-summary${this.query(query)}`,
    );
  }

  private query(range: ReportQuery): string {
    const parts = Object.entries(range)
      .filter(([, value]) => Boolean(value))
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`);
    return parts.length ? `?${parts.join('&')}` : '';
  }
}

// ── the deleted-records adapters ────────────────────────────────────────────
//
// The shared deleted-records screen renders a `name`, and none of these three
// entities has one that reads on its own: a stoppage's code is a counter and a
// work order's is too. Each names the thing somebody would recognise it by.

/** A deleted reason already has a `name`, so this exists only for the route. */
@Injectable({ providedIn: 'root' })
export class DowntimeReasonsDeletedApi extends DowntimeReasonsApi {}

/** A stoppage is recognised by its MACHINE and when it started, not its code. */
@Injectable({ providedIn: 'root' })
export class DowntimeEventsDeletedApi extends DowntimeEventsApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          name: (row as any).machine?.name ?? row.code,
        })),
      })),
    );
  }
}

/** A work order is recognised by what it said to do. */
@Injectable({ providedIn: 'root' })
export class MaintenanceOrdersDeletedApi extends MaintenanceOrdersApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          name: row.description || row.code,
        })),
      })),
    );
  }
}
