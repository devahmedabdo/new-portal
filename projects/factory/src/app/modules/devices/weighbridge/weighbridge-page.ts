import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ModalService, provideModal } from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Icon,
  Kpi,
  Loading,
  Option,
  SaControl,
  Select,
  TooltipDirective,
} from '@space/ui';
import { FormsModule } from '@angular/forms';

import { PERM } from '../../../core/permissions/perm-keys';
import { LookupItem } from '../../../core/models/erp.models';
import { DeviceReadingsService } from '../../../core/services/device-readings.service';
import { DevicesApi, WeighingTicketsApi } from '../data-access/devices.api';
import {
  DeviceLiveSnapshot,
  DeviceRow,
  WeighingTicketRow,
  formatMinutes,
  minutesSince,
} from '../data-access/devices.models';
import { CancelTicketModal } from './cancel-ticket-modal';
import { WeighingCaptureModal } from './weighing-capture-modal';

/**
 * How often the gate board refreshes itself.
 *
 * Still a timer, and deliberately: a ticket opened at the OTHER gate PC is a
 * change no device event announces. The scale is pushed; the board is not.
 */
const BOARD_INTERVAL_MS = 15_000;

/**
 * The weighbridge gate (`/weighbridge`) — trucks on site, and their weights.
 *
 * ## The board IS the state, because "open" means a truck is here
 *
 * There is no separate "on site" flag anywhere: an open ticket is a truck that
 * has been weighed once and not yet weighed again, which is exactly the same
 * fact. So this screen is a list of open tickets and the two things an operator
 * does to them — take the second weight, or call the visit off.
 *
 * ## The scale is on the screen, live, before anything is opened
 *
 * The indicator streams to this page over the notification socket. That is not
 * decoration: a weight is captured by a SERVER-side read at the moment the
 * button is pressed, so the operator needs to see that the bridge is settled
 * and at what — otherwise the first they learn of a moving truck is a refused
 * save.
 *
 * ## A settle ARMS the screen; it is not banked
 *
 * `weight_stable` is raised once, on the edge where the indicator settles, and
 * it is where a real indicator's SEND button lands. What this screen does with
 * it is offer to weigh — it does NOT keep the number and send it later.
 *
 * That is forced by the server and it is right. `resolveCapture` reads a
 * READABLE indicator live rather than trusting a stored event, because a polled
 * scale deposits a settle for every truck, for the empty bridge, and for a
 * connection test — any of which would otherwise land on this ticket as a
 * plausible figure somebody is paid on. So the prompt below is armed only while
 * the LIVE reading still says settled at that same weight, which is precisely
 * the condition under which pressing the button will succeed.
 *
 * ## The plate is what a weight is missing
 *
 * A settled weight names no truck; only the operator knows which one is on the
 * bridge. So the arrival box is the other half of the interaction, and asking
 * the server first turns "that plate is already on site" from a refused save
 * into a routing decision.
 *
 * ## Nothing here decides tare versus gross, and nothing computes the net
 *
 * The ticket's `direction` decides which of the two weights is the load — an
 * inbound truck arrives full, an outbound one leaves full — so there is no
 * "tare or gross?" question to ask. And `abs(first − second)` is the server's,
 * on `close`; the capture modal previews it so the figure is visible before it
 * is committed, kept arithmetically identical, but the stored number is never
 * the browser's.
 */
@Component({
  selector: 'app-weighbridge-page',
  templateUrl: './weighbridge-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    RouterLink,
    FormsModule,
    Card,
    Kpi,
    Icon,
    Badge,
    Btn,
    Alert,
    Loading,
    SaControl,
    Select,
    Option,
    TooltipDirective,
    HasPermDirective,
  ],
  providers: [...provideModal()],
})
export class WeighbridgePage implements OnDestroy {
  protected readonly PERM = PERM;
  protected readonly formatMinutes = formatMinutes;
  protected readonly minutesSince = minutesSince;

  private readonly api = inject(WeighingTicketsApi);
  private readonly devicesApi = inject(DevicesApi);
  private readonly readings = inject(DeviceReadingsService);
  private readonly modalService = inject(ModalService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly onSite = signal<WeighingTicketRow[]>([]);
  protected readonly loading = signal(false);

  /** What the operator has typed into the plate box. */
  protected plate = '';
  protected readonly checking = signal(false);
  /** The open ticket for the typed plate, once we have asked. */
  protected readonly matched = signal<WeighingTicketRow | null>(null);
  protected readonly checkedPlate = signal<string>('');

  // ── the bridge ─────────────────────────────────────────────────────────────

  protected readonly scales = signal<LookupItem[]>([]);
  protected readonly scaleId = signal<string>('');

  /** Released on destroy — the socket subscription is reference counted. */
  private readonly release = this.readings.watch();

  /** The live figure, or null when it has gone stale. See the service. */
  protected readonly live = computed(() =>
    this.readings.readingFor(this.scaleId())(),
  );

  /** Whether the connection carrying it is up. Shown, never depended on. */
  protected readonly connected = this.readings.live;

  /**
   * The last settle, kept only so `armed` can check it is still true.
   *
   * Cleared once a capture is opened for it: the settle edge fires once per
   * truck, so re-arming on the same one would offer to weigh a load that has
   * already been weighed.
   */
  private readonly lastSettle = signal<{ value: number; at: string } | null>(null);

  /**
   * The bridge is settled, and the button will work.
   *
   * Both halves matter. The settle is the EVENT that says a weighing is now
   * possible; the live reading is what says it still is. A prompt that outlived
   * the truck would send an operator to a capture the server then refuses — and
   * a prompt that fired on the live reading alone would appear every second the
   * bridge sat empty and settled at zero.
   */
  protected readonly armed = computed<{ value: number; at: string } | null>(() => {
    const settle = this.lastSettle();
    const live = this.live();
    if (!settle || !live) return null;
    if (live.stable !== true) return null;
    // The truck moved and settled at something else, or a different one drove
    // on. Either way this is no longer the weight that was announced.
    if (live.value !== settle.value) return null;
    return settle;
  });

  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.load();
    this.timer = setInterval(() => this.load(), BOARD_INTERVAL_MS);
    this.loadScales();

    /*
     * The settle edge.
     *
     * Filtered to the scale on screen: a site with two bridges must not have
     * the far one arming the near one's button.
     */
    this.readings.settled$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => {
        if (String(event.deviceId) !== this.scaleId()) return;
        const value = event.payload?.['value'];
        if (typeof value !== 'number') return;
        this.lastSettle.set({ value, at: event.at });
      });
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.release();
  }

  /**
   * The scales, and the live figure seeded from what one already said.
   *
   * `list` with a filter rather than `lookup`, for the same reason the capture
   * modal does it: `/devices/lookup` takes a search term and no device type, so
   * the picker would offer a temperature sensor — which reports a number too,
   * and would put a load of 23 kg on a ticket with nothing reading as an error.
   */
  private loadScales(): void {
    this.devicesApi
      .list({ limit: 50, columns: { deviceType: 'scale', enabled: 'true' } })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((page) => {
        const rows: DeviceRow[] = page?.items ?? [];
        this.scales.set(
          rows.map((row) => ({
            _id: String(row._id),
            label: `${row.code} — ${row.name?.ar || row.name?.en || ''}`,
          })) as LookupItem[],
        );

        // One scale is the common case at a gate.
        if (rows.length === 1) this.selectScale(String(rows[0]._id));
      });
  }

  protected selectScale(deviceId: string): void {
    this.scaleId.set(deviceId ?? '');
    this.lastSettle.set(null);
    if (!deviceId) return;

    /*
     * Ask once what the bridge says right now.
     *
     * The stream starts at the NEXT reading, so a page opened on a truck that
     * is already parked and settled would show nothing until it moves. The
     * event's own timestamp is used rather than now, so a reading that was
     * already old does not arrive looking fresh.
     */
    this.devicesApi
      .live(deviceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (snapshot: DeviceLiveSnapshot | null) => {
          const latest = snapshot?.latest;
          if (!latest) return;

          const value = latest.payload?.['value'];
          const unit = latest.payload?.['unit'];
          const stable = latest.payload?.['stable'];
          const at = Date.parse(latest.receivedAt ?? latest.timestamp ?? '');

          this.readings.seed(deviceId, {
            value: typeof value === 'number' ? value : null,
            unit: typeof unit === 'string' ? unit : null,
            stable: typeof stable === 'boolean' ? stable : undefined,
            at: Number.isFinite(at) ? at : Date.now(),
          });
        },
        error: () => undefined,
      });
  }

  // ── the board ──────────────────────────────────────────────────────────────

  protected load(): void {
    this.loading.set(true);
    this.api
      .open()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.onSite.set(rows ?? []);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  protected readonly inboundCount = computed(
    () => this.onSite().filter((row) => row.direction === 'inbound').length,
  );

  protected readonly outboundCount = computed(
    () => this.onSite().filter((row) => row.direction === 'outbound').length,
  );

  /**
   * The truck that has been here longest, in minutes.
   *
   * The one number on this screen that is a question rather than a fact: a
   * truck on site for two hours is either a loading bay that is behind or a
   * ticket somebody forgot to close, and both want looking at.
   */
  protected readonly longestWait = computed<number | null>(() => {
    const waits = this.onSite()
      .map((row) => minutesSince(row.firstWeight?.at))
      .filter((value): value is number => value !== null);
    return waits.length ? Math.max(...waits) : null;
  });

  // ── the arrival box ────────────────────────────────────────────────────────

  /**
   * Is this plate already on site?
   *
   * The routing decision. The server refuses a second open ticket for one
   * plate — a second first-weight would orphan the first and the truck would
   * leave with a net computed against the wrong arrival — so asking first turns
   * that rule into "take the second weight" rather than into a 422 somebody has
   * to interpret.
   */
  protected check(): void {
    const plate = this.plate.trim().toUpperCase();
    if (!plate) return;

    this.checking.set(true);
    this.api
      .openForPlate(plate)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (ticket) => {
          this.checking.set(false);
          this.checkedPlate.set(plate);
          this.matched.set(ticket ?? null);
        },
        error: () => {
          this.checking.set(false);
          this.checkedPlate.set(plate);
          this.matched.set(null);
        },
      });
  }

  protected resetCheck(): void {
    this.plate = '';
    this.matched.set(null);
    this.checkedPlate.set('');
  }

  /** The first weight — a new arrival. */
  protected weighIn(direction: 'inbound' | 'outbound'): void {
    this.openCapture({
      mode: 'first',
      direction,
      plate: this.checkedPlate() || this.plate.trim().toUpperCase(),
    });
  }

  /** The second weight — the truck has come back. */
  protected weighOut(ticket: WeighingTicketRow): void {
    this.openCapture({ mode: 'second', ticket });
  }

  private openCapture(data: Record<string, unknown>): void {
    /*
     * The settle is spent the moment it sends somebody to the scale.
     *
     * Leaving it would re-arm the prompt for a truck that has just been
     * weighed and has not moved — the bridge is still reporting the same
     * settled figure — and offer the same weighing again.
     */
    this.lastSettle.set(null);

    const ref = this.modalService.open(WeighingCaptureModal, { data }, 'top');
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      if (saved) {
        this.load();
        this.resetCheck();
      }
    });
  }

  /**
   * Calls the visit off, with a reason.
   *
   * Its own modal rather than a confirm dialog, because the reason is REQUIRED
   * and a confirm has no field for one. Sending a placeholder to satisfy the
   * server would defeat the point: a gate log full of "cancelled" with no why
   * is one nobody can audit, which is exactly why the server demands it.
   */
  protected cancel(ticket: WeighingTicketRow): void {
    const ref = this.modalService.open(
      CancelTicketModal,
      { data: { ticket } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((done) => {
      if (done) this.load();
    });
  }
}
