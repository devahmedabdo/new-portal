import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';

import { ErpResource } from '../../../core/services/erp-resource';
import { ObjectId } from '../../../core/models/erp.models';
import {
  DeviceCapabilityName,
  DeviceCapabilityReport,
  DeviceConnectionTestResult,
  DeviceEventRow,
  DeviceEventType,
  DeviceLiveSnapshot,
  DevicePayload,
  DeviceProfileEnums,
  DeviceProfilePayload,
  DeviceProfileRow,
  DeviceReading,
  DeviceRow,
  DeviceStatusRow,
  DeviceStatusSummary,
  WeighingCapturePayload,
  WeighingTicketPayload,
  WeighingDirection,
  WeighingTicketRow,
} from './devices.models';

/**
 * A query string from the parts that were actually given.
 *
 * `ApiService.get` takes a path only — `list` is the one that assembles a
 * query — and both event endpoints return a bare array rather than a page, so
 * they cannot go through it. An undefined value is DROPPED rather than sent as
 * the string "undefined", which a server-side enum check would reject.
 */
function queryString(params: Record<string, unknown>): string {
  const parts = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`,
    );
  return parts.length ? `?${parts.join('&')}` : '';
}

/**
 * The protocol catalogue — `apps/erp/src/modules/devices/device-profiles`.
 *
 * A profile is the protocol as data, which is what makes a new indicator model
 * a row rather than a release.
 */
@Injectable({ providedIn: 'root' })
export class DeviceProfilesApi extends ErpResource<
  DeviceProfileRow,
  DeviceProfilePayload
> {
  static readonly PATH = 'device-profiles';
  readonly path = DeviceProfilesApi.PATH;

  /**
   * The enums, and crucially `implementedProtocols`.
   *
   * The form needs BOTH lists: everything a profile may declare, and the
   * subset this build can actually drive. Showing only the drivable ones would
   * make the register unable to describe the estate; showing them
   * indistinguishably would promise communication that never happens.
   */
  enums(): Observable<DeviceProfileEnums> {
    return this.api.get<DeviceProfileEnums>(`${this.path}/enums`);
  }
}

/** The device register — `apps/erp/src/modules/devices`. */
@Injectable({ providedIn: 'root' })
export class DevicesApi extends ErpResource<DeviceRow, DevicePayload> {
  static readonly PATH = 'devices';
  readonly path = DevicesApi.PATH;

  /** Counts per observed status, plus how many the gateway is really driving. */
  statusSummary(): Observable<DeviceStatusSummary> {
    return this.api.get<DeviceStatusSummary>(`${this.path}/status-summary`);
  }

  /**
   * Just the observed cache, for a monitor that refreshes every few seconds.
   *
   * Deliberately not `get()`: a status column ticking over should not re-send
   * the configuration, the profile and the location on every poll.
   */
  status(id: ObjectId): Observable<DeviceStatusRow> {
    return this.api.get<DeviceStatusRow>(`${this.path}/${id}/status`);
  }

  /**
   * What this device can be asked, so the screen renders exactly those buttons.
   *
   * An indicator with no remote ZERO never shows one — the capability list is
   * the authority, not the device type.
   */
  capabilities(id: ObjectId): Observable<DeviceCapabilityReport> {
    return this.api.get<DeviceCapabilityReport>(`${this.path}/${id}/capabilities`);
  }

  /** The newest reading and the newest settled one, for the live panel. */
  live(id: ObjectId): Observable<DeviceLiveSnapshot> {
    return this.api.get<DeviceLiveSnapshot>(`${this.path}/${id}/live`);
  }

  /** The whole trail. `eventType` narrows it server-side. */
  /**
   * One page of the trail, newest first.
   *
   * Paged rather than capped: a scale talking every few seconds fills a
   * screenful in a minute, and "the last 500" is not a place anybody can return
   * to. The server answers in the ERP's usual list envelope, so the page and
   * the total come back with the rows.
   */
  events(
    id: ObjectId,
    query: { eventType?: DeviceEventType; page?: number; limit?: number } = {},
  ): Observable<Paginated<DeviceEventRow>> {
    return this.api.list<DeviceEventRow>(`${this.path}/${id}/events`, {
      page: query.page,
      limit: query.limit,
      ...(query.eventType ? { columns: { eventType: query.eventType } } : {}),
    });
  }

  /**
   * Connections, errors and commands only.
   *
   * Its own call rather than a client-side filter of `events`: a logs tab that
   * pulled a thousand weights to show ten failures would be slow and would
   * miss the older failures entirely.
   */
  logs(id: ObjectId, query: { limit?: number } = {}): Observable<DeviceEventRow[]> {
    return this.api.get<DeviceEventRow[]>(
      `${this.path}/${id}/logs${queryString(query)}`,
    );
  }

  /**
   * Reach the device and report what came back.
   *
   * Answers 200 with `success: false` for an unreachable device — being
   * unplugged is an expected answer to a diagnostic, not a server fault — but
   * 422 for a protocol with no driver, because that is a configuration the ERP
   * cannot act on at all.
   */
  testConnection(id: ObjectId): Observable<DeviceConnectionTestResult> {
    return this.api.post<DeviceConnectionTestResult>(
      `${this.path}/${id}/test-connection`,
      {},
    );
  }

  /**
   * Take a picture now, and get the bytes back.
   *
   * A PREVIEW: the weighbridge takes its own at the instant a weight is
   * captured, because a frame from thirty seconds earlier shows the previous
   * lorry. This is the gate operator checking the truck is in shot and the lens
   * is not covered — which was otherwise only discoverable afterwards, by
   * opening a finished ticket.
   *
   * A blob, because the endpoint is authenticated: a bare src has no bearer
   * token. Object-URL it and revoke that url when it is replaced.
   */
  capture(id: ObjectId) {
    return this.api.downloadPost(`${this.path}/${id}/capture`);
  }

  /** One reading, now. Recorded in the trail like any other. */
  read(id: ObjectId): Observable<DeviceReading> {
    return this.api.post<DeviceReading>(`${this.path}/${id}/read`, {});
  }

  /**
   * Send a command the device declared it accepts.
   *
   * Refused before anything is sent when the capability is absent, so a screen
   * that renders from `capabilities()` can never offer an unsupported button.
   */
  command(
    id: ObjectId,
    command: DeviceCapabilityName,
    payload?: Record<string, unknown>,
  ): Observable<{ success: boolean; message?: string }> {
    return this.api.post<{ success: boolean; message?: string }>(
      `${this.path}/${id}/commands`,
      { command, ...(payload ? { payload } : {}) },
    );
  }
}

/**
 * The weighbridge — `apps/erp/src/modules/weighbridge`.
 *
 * A business module that consumes the device platform. It reads a scale and
 * decides what the reading MEANS; it knows no protocol, which is why a new
 * indicator driver is invisible to this screen.
 */
@Injectable({ providedIn: 'root' })
export class WeighingTicketsApi extends ErpResource<
  WeighingTicketRow,
  WeighingTicketPayload
> {
  static readonly PATH = 'weighing-tickets';
  readonly path = WeighingTicketsApi.PATH;

  enums(): Observable<{ directions: string[]; statuses: string[] }> {
    return this.api.get<{ directions: string[]; statuses: string[] }>(
      `${this.path}/enums`,
    );
  }

  /**
   * Every truck currently on site — the gate board.
   *
   * Its own endpoint rather than a filter: it is asked constantly and the
   * answer is a handful of rows against years of closed tickets.
   */
  open(): Observable<WeighingTicketRow[]> {
    return this.api.get<WeighingTicketRow[]>(`${this.path}/open`);
  }

  /**
   * Is this plate already here?
   *
   * Asked on every plate entry so a returning truck finds its own first weight
   * instead of the operator searching. Resolves to null when it is not — "no"
   * is a valid answer, not a missing resource.
   */
  openForPlate(plate: string): Observable<WeighingTicketRow | null> {
    return this.api.get<WeighingTicketRow | null>(
      `${this.path}/open-for-plate/${encodeURIComponent(plate)}`,
    );
  }

  /**
   * Closed weighings no document has claimed yet.
   *
   * What a goods receipt may cite (`inbound`) or a despatch may (`outbound`).
   * Its own endpoint rather than a filter, because "linked to nothing" is not a
   * value a query string carries — `goodsReceiptId=null` would need the server
   * to read a null as `$exists: false`, and a picker built on that translation
   * offers every ticket ever made the day it stops matching.
   *
   * Returns whole tickets rather than `{ _id, label }` rows, so this does NOT
   * go through the lookup cache: the option has to show the plate, the net and
   * the time, because two trucks from one supplier on one morning are otherwise
   * indistinguishable in a dropdown.
   */
  linkable(
    direction: WeighingDirection = 'inbound',
  ): Observable<WeighingTicketRow[]> {
    return this.api.get<WeighingTicketRow[]>(
      `${this.path}/linkable?direction=${direction}`,
    );
  }

  /**
   * The photograph taken when one of the two weights was captured.
   *
   * A BLOB, never an `<img src>`: the endpoint is authenticated, so a bare URL
   * in a tag arrives with no bearer token. Fetch it, `URL.createObjectURL` it,
   * and revoke that url when it is replaced — the same shape the company logo
   * uses, and for the same reason.
   *
   * Ask the ticket first. `firstWeight.imageKey` says whether there is one, and
   * most weighings have none: no camera paired, none bought, or one unplugged.
   * Probing this to find out answers 422, which reads as a broken screen in a
   * browser console.
   */
  image(id: ObjectId, which: 'first' | 'second') {
    return this.api.download(`${this.path}/${id}/image/${which}`);
  }

  /**
   * The second weight, and the net.
   *
   * `POST`, not a PATCH, and on the `post` permission: this is the moment the
   * net becomes a figure a supplier is paid on, and whoever drives the truck
   * onto the bridge is routinely not whoever signs the ticket.
   */
  close(id: ObjectId, body: WeighingCapturePayload): Observable<WeighingTicketRow> {
    return this.api.post<WeighingTicketRow>(`${this.path}/${id}/close`, body);
  }

  /** Voids the ticket, with a reason. The row stays — it is a gate record. */
  cancel(id: ObjectId, reason: string): Observable<WeighingTicketRow> {
    return this.api.post<WeighingTicketRow>(`${this.path}/${id}/cancel`, { reason });
  }
}

// ── the deleted-records adapters ────────────────────────────────────────────
//
// The shared deleted-records screen renders a `name`. A device and a profile
// both have one, so those two exist only so the routes have a class to name.
// A weighing ticket does NOT: its code is a counter, and what somebody
// restoring one recognises is the registration plate.

/** @see the note above — the row already has a name. */
@Injectable({ providedIn: 'root' })
export class DevicesDeletedApi extends DevicesApi {}

@Injectable({ providedIn: 'root' })
export class DeviceProfilesDeletedApi extends DeviceProfilesApi {}

/** A ticket is recognised by its PLATE, not by WT-00042. */
@Injectable({ providedIn: 'root' })
export class WeighingTicketsDeletedApi extends WeighingTicketsApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          name: (row as any).vehiclePlate ?? row.code,
        })),
      })),
    );
  }
}
