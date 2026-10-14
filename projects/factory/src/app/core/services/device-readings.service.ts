import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';

import { NotificationCenterService } from './notification-center.service';

/** What the gateway broadcasts, and what asks for it. See the ERP gateway. */
const READING_EVENT = 'device:reading';
const WATCH = 'devices:watch';
const UNWATCH = 'devices:unwatch';

/**
 * How long a reading is treated as current.
 *
 * A polled scale sends about one a second. If they stop — the cable is out, the
 * gateway is restarting, the indicator is off — the last number would otherwise
 * sit on screen looking live for ever, and somebody would capture a weight from
 * a scale that is not there. Three missed readings is the shortest window that
 * does not flicker on an ordinary hiccup.
 */
const STALE_AFTER_MS = 4_000;

/**
 * One reading, as it comes off the socket.
 *
 * The shape is `DeviceGatewayService.onReading`'s: the device it came from,
 * flattened onto the adapter's own reading.
 */
export interface DeviceReadingEvent {
  deviceId: string;
  deviceCode: string | null;
  /** When the server broadcast it. */
  at: string;
  eventType: string;
  /** The device's own timestamp, where it gave one. */
  timestamp?: string;
  payload?: { value?: number; unit?: string; stable?: boolean; [k: string]: unknown };
  metadata?: Record<string, unknown>;
}

/** The live figure for one device, with the age that says whether to trust it. */
export interface DeviceLiveReading {
  value: number | null;
  unit: string | null;
  /** Three-valued on purpose: an indicator that never says is not "settled". */
  stable: boolean | undefined;
  /** When it reached this browser, in `Date.now()` terms. */
  at: number;
}

/**
 * The live device stream — the scale on screen, without a timer.
 *
 * ## Why this exists at all
 *
 * The weighbridge used to ask `GET /devices/:id/live` every 1.5 seconds while
 * the capture modal was open. That is a request every 1.5 seconds for a number
 * the server already knows the instant it changes, and it is also WRONG at the
 * edges: a truck that settles and is driven off inside one interval is a stable
 * weight the operator never saw offered. The reading is pushed now.
 *
 * ## Two kinds of event, and only one of them can become a document
 *
 * `weight_reading` is the stream — about one a second, each superseded by the
 * next, kept fifteen minutes server-side. It is what the big number on the gate
 * screen shows, and it is never on its own a capture.
 *
 * `weight_stable` is raised ONCE, on the edge where the indicator settles. That
 * is the moment a real indicator's SEND button lands, and it is what `settled$`
 * carries. A stream of events rather than a signal, deliberately: a signal
 * holds its last value, and a screen mounted afterwards would act on a settle
 * that happened before it existed.
 *
 * ## It does not open a connection
 *
 * Section 27 — one socket for the whole app. This rides the notification
 * connection through `listen`/`join`, so a PC with the gate screen and the bell
 * open holds one socket, not two.
 *
 * ## Nothing here decides what a weight MEANS
 *
 * No tare, no gross, no ticket. Which capture a settled weight belongs to is
 * decided by the ticket's `direction`, and that is the weighbridge's business —
 * the same separation the server keeps between an adapter and a weighing
 * ticket.
 */
@Injectable({ providedIn: 'root' })
export class DeviceReadingsService {
  private readonly notifications = inject(NotificationCenterService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * The latest live reading per device id.
   *
   * A map rather than one value, because a site with two bridges has two, and a
   * screen showing the wrong one is a truck weighed on the wrong scale.
   */
  private readonly readings = signal<Record<string, DeviceLiveReading>>({});

  /**
   * A tick that ages the readings out.
   *
   * `readingFor` compares against `Date.now()`, which is not reactive — with
   * nothing moving, a scale that went quiet would keep rendering as live until
   * the next unrelated change-detection pass. The timer runs only while
   * somebody is watching.
   */
  private readonly now = signal(Date.now());
  private ageTimer: ReturnType<typeof setInterval> | null = null;

  /** Settled weights, as they happen. Not replayed — see the class note. */
  private readonly settled = new Subject<DeviceReadingEvent>();
  readonly settled$ = this.settled.asObservable();

  /** Whether the underlying connection is up. A screen may say so. */
  readonly live = this.notifications.live;

  private watchers = 0;
  private releaseListen: (() => void) | null = null;
  private releaseJoin: (() => void) | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.teardown());
  }

  /**
   * Start receiving, and stop when the returned function is called.
   *
   * Reference counted so the gate screen and a capture modal opened on top of
   * it share one subscription — and so closing the modal does not stop the
   * board behind it from updating.
   */
  watch(): () => void {
    if (this.watchers === 0) {
      /*
       * Make sure there IS a connection, rather than assuming one.
       *
       * `start()` is called by the notification BELL, a component in the shell
       * — so without this the gate screen's scale works only because
       * an unrelated widget happens to be on the page, and goes silently dark
       * the day somebody hides the bell or renders this screen outside the
       * layout. It is idempotent: a session already connected pays nothing.
       */
      this.notifications.start();

      this.releaseListen = this.notifications.listen<DeviceReadingEvent>(
        READING_EVENT,
        (event) => this.receive(event),
      );
      this.releaseJoin = this.notifications.join(WATCH, UNWATCH);
      this.ageTimer = setInterval(() => this.now.set(Date.now()), 1_000);
    }
    this.watchers += 1;

    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.watchers -= 1;
      if (this.watchers <= 0) this.teardown();
    };
  }

  /**
   * The live figure for one device, or null when there is nothing current.
   *
   * Returns a `computed`, so a template binds it once and it tracks both the
   * arriving readings and the staleness clock.
   */
  readingFor(deviceId: string | null | undefined) {
    return computed<DeviceLiveReading | null>(() => {
      if (!deviceId) return null;
      const reading = this.readings()[String(deviceId)];
      if (!reading) return null;
      return this.now() - reading.at > STALE_AFTER_MS ? null : reading;
    });
  }

  /**
   * Seed the figure from a snapshot the screen already fetched.
   *
   * The socket only carries what arrives AFTER it connects, so a screen opened
   * on a settled truck that is not moving would show nothing until the next
   * reading — on a manual-mode indicator, never. The REST snapshot answers
   * "what does it say right now"; this is where that answer meets the stream,
   * and a pushed reading overwrites it a moment later.
   */
  seed(deviceId: string, reading: DeviceLiveReading): void {
    if (!deviceId) return;
    this.readings.update((all) => ({ ...all, [String(deviceId)]: reading }));
  }

  private receive(event: DeviceReadingEvent): void {
    if (!event?.deviceId) return;

    const value = event.payload?.['value'];
    const unit = event.payload?.['unit'];
    const stable = event.payload?.['stable'];

    this.readings.update((all) => ({
      ...all,
      [String(event.deviceId)]: {
        value: typeof value === 'number' ? value : null,
        unit: typeof unit === 'string' ? unit : null,
        stable: typeof stable === 'boolean' ? stable : undefined,
        at: Date.now(),
      },
    }));

    // The edge, and the only thing a ticket is ever built from.
    if (event.eventType === 'weight_stable') this.settled.next(event);
  }

  private teardown(): void {
    this.watchers = 0;
    this.releaseListen?.();
    this.releaseJoin?.();
    this.releaseListen = null;
    this.releaseJoin = null;
    if (this.ageTimer) clearInterval(this.ageTimer);
    this.ageTimer = null;
  }
}
