import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Badge, Card } from '@space/ui';

import { DevicesApi } from '../../data-access/devices.api';
import {
  DeviceEventRow,
  DeviceLiveSnapshot,
  minutesSince,
} from '../../data-access/devices.models';

/**
 * How often the live panel asks. A weighbridge operator watches this number.
 *
 * Two seconds is the slowest that still feels live under somebody's hand and
 * the fastest that is free — the endpoint reads two documents. It is POLLED
 * rather than pushed because the ERP runs no socket gateway, deliberately: an
 * offline factory installation with one server does not need one, and adding
 * it for this panel would be a second transport to keep alive.
 */
const LIVE_INTERVAL_MS = 2_000;

/**
 * How old a reading may be before the panel says so, in seconds.
 *
 * A live figure that has stopped updating is the dangerous display: it looks
 * current and is not, and somebody would capture it. So a stale reading is
 * marked rather than shown plainly — the same rule as the register's status
 * badge, for the same reason.
 */
const STALE_AFTER_SECONDS = 15;

/**
 * The live-data tab — what the device is saying right now.
 *
 * ## Two readings, not one, and the difference is the whole point
 *
 * `latest` is whatever arrived last; `lastStable` is the last one the indicator
 * said had SETTLED. On a bridge with a truck rolling on, those differ by
 * hundreds of kilogrammes, and only the settled one may be captured onto a
 * ticket. Showing one number would hide which.
 *
 * ## A stale live figure is worse than no figure
 *
 * A panel still showing 41,250 kg from four minutes ago looks exactly like a
 * panel showing it now. So the age is displayed and an old reading is marked —
 * unstyled staleness is how somebody captures a weight the scale is no longer
 * reporting.
 */
@Component({
  selector: 'app-device-live-tab',
  templateUrl: './device-live-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Card, Badge, Alert],
})
export class DeviceLiveTab implements OnInit, OnDestroy {
  readonly deviceId = input.required<string>();

  private readonly api = inject(DevicesApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly snapshot = signal<DeviceLiveSnapshot | null>(null);
  protected readonly failed = signal(false);
  /** Re-read on every tick so the "seconds ago" actually moves. */
  protected readonly now = signal(Date.now());

  private timer: ReturnType<typeof setInterval> | null = null;

  protected readonly latest = computed(() => this.snapshot()?.latest ?? null);
  protected readonly lastStable = computed(() => this.snapshot()?.lastStable ?? null);

  /** Seconds since the newest reading, recomputed as `now` ticks. */
  protected readonly ageSeconds = computed(() => {
    const at = this.latest()?.timestamp;
    if (!at) return null;
    return Math.max(0, Math.round((this.now() - new Date(at).getTime()) / 1000));
  });

  protected readonly isStale = computed(() => {
    const age = this.ageSeconds();
    return age !== null && age > STALE_AFTER_SECONDS;
  });

  /**
   * Does the newest reading say it has settled?
   *
   * Three-valued on purpose: `undefined` is an indicator that never reports
   * stability, and rendering its silence as "settled" is precisely what the
   * platform's three-valued stability exists to prevent. So it shows as
   * unknown, not as stable.
   */
  protected readonly stable = computed<boolean | undefined>(() => {
    const value = this.latest()?.payload?.['stable'];
    return typeof value === 'boolean' ? value : undefined;
  });

  /**
   * `ngOnInit`, not the constructor.
   *
   * `deviceId` is a required signal input, and reading one before Angular has
   * set it throws NG0950 — which is after construction. Polling from the
   * constructor made every tab throw the moment it was opened.
   */
  ngOnInit(): void {
    this.poll();
    this.timer = setInterval(() => {
      this.now.set(Date.now());
      this.poll();
    }, LIVE_INTERVAL_MS);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private poll(): void {
    this.api
      .live(this.deviceId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (snapshot) => {
          this.snapshot.set(snapshot);
          this.failed.set(false);
        },
        // A failed tick keeps the last figure and flags it, rather than
        // blanking the panel — a blank reads as "the scale is at zero".
        error: () => this.failed.set(true),
      });
  }

  /** Minutes since, for the settled reading where seconds are too fine. */
  protected minutesAgo(row: DeviceEventRow | null): number | null {
    return minutesSince(row?.timestamp);
  }

  /** Everything in the payload that is not one of the three headline fields. */
  protected extras(row: DeviceEventRow | null): { key: string; value: unknown }[] {
    if (!row?.payload) return [];
    return Object.entries(row.payload)
      .filter(([key]) => key !== 'value' && key !== 'unit' && key !== 'stable')
      .map(([key, value]) => ({ key, value }));
  }
}
