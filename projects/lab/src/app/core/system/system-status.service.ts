import { Injectable, computed, signal } from '@angular/core';

/** Mirrors `CheckSystemExpiry::DAYS` — grace days past the expiry date. */
export const EXPIRY_ALLOWANCE_DAYS = 3;
/** Start warning this many days before the hard cutoff. */
export const EXPIRY_WARN_DAYS = 10;

/**
 * System status streamed from backend response headers on EVERY api call
 * (no polling): `Expire-Days` (CheckSystemExpiry) and `X-Has-Alerts`
 * (CheckIfHasAlerts). The interceptor writes here; the shell and the
 * alerts service react to the signals.
 */
@Injectable({ providedIn: 'root' })
export class SystemStatusService {
  /** Days until the hard cutoff (expiry date + allowance); null = unknown. */
  readonly expireDays = signal<number | null>(null);
  /** Backend answered 423 — subscription is past the grace period. */
  readonly expired = signal(false);
  /** There are published dashboard alerts to fetch. */
  readonly hasAlerts = signal(false);
  /** Settings' support-access toggle is on — support can access the dashboard. */
  readonly supportAccess = signal(false);

  /** Header chip visibility: inside the warning window or already expired. */
  readonly expiryVisible = computed(() => {
    if (this.expired()) return true;
    const days = this.expireDays();
    return days !== null && days <= EXPIRY_WARN_DAYS;
  });

  /** Danger styling: past the expiry date (inside or beyond the grace). */
  readonly expiryCritical = computed(() => {
    if (this.expired()) return true;
    const days = this.expireDays();
    return days !== null && days <= EXPIRY_ALLOWANCE_DAYS;
  });

  readFromHeaders(headers: { get(name: string): string | null }): void {
    const expireDays = headers.get('X-Expire-Days');
    if (expireDays !== null && /^-?\d+$/.test(expireDays)) {
      this.expireDays.set(Number(expireDays));
      this.expired.set(false);
    }

    const hasAlerts = headers.get('X-Has-Alerts');
    if (hasAlerts !== null) this.hasAlerts.set(hasAlerts === 'true');
  }

  markExpired(): void {
    this.expired.set(true);
  }
}
