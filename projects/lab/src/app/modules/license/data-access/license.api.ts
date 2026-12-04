import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';

/**
 * An offline laboratory server's licence (`/license`, offline profile only —
 * see `apps/lab/src/offline/license` on the server).
 */
export type LicenseState =
  | 'valid'
  | 'grace'
  | 'expired'
  | 'not-yet-valid'
  | 'other-laboratory'
  | 'other-installation'
  /** The licence is bound to another PC: this server is a copy (2026-11-29). */
  | 'other-machine'
  /** The licence was cancelled on this PC (to move to another): read-only for good. */
  | 'released'
  | 'clock-rolled-back'
  | 'missing'
  | 'malformed'
  | 'unsupported-schema'
  | 'unknown-key'
  | 'bad-signature';

export interface LicenseStatus {
  state: LicenseState;
  daysRemaining: number | null;
  /** This installation's key fingerprint — what a licence is bound to. */
  installation: string;
  /** When the licence was cancelled on this PC. */
  releasedAt?: string | null;
  license: {
    licenseId: string;
    laboratory: { id: string; code: string; name: string };
    edition: 'offline-standalone' | 'offline-host';
    expiresAt: string | null;
    graceDays: number;
    /** What it grants now: an ended feature (Space Link past its yearly end) is not in it. */
    features: string[] | 'all';
    /** Features that end before the licence, code → ISO end (servers since 1.1.23): Space Link's yearly subscription. */
    featureEnds?: Record<string, string> | null;
    limits: { maxDevices?: number; users?: number; branches?: number };
    /** The licence names this PC (servers since 1.1.12). */
    boundToMachine?: boolean;
  } | null;
}

/** `POST /license/release`: `released`, or `failed` with `reason` (unreachable · not-configured · other-machine · refused …). */
export interface ReleaseResult {
  outcome: 'released' | 'failed';
  reason?: string;
  message?: string;
  status: LicenseStatus;
}

/** Usable now: full use, writes included. Anything else is read-only. */
export const usable = (state: LicenseState) => state === 'valid' || state === 'grace';

/**
 * `POST /license/refresh` — what asking the platform found. Always a 200:
 *
 *   updated  a newer licence is installed (the features may have changed)
 *   current  the installed licence is the newest
 *   none     the platform has issued no licence to this server
 *   failed   `reason`: unreachable · not-configured · unknown · moved ·
 *            refused · malformed — or a licence state, when the platform's
 *            licence cannot be used here
 */
export interface RefreshResult {
  outcome: 'updated' | 'current' | 'none' | 'failed';
  reason?: string;
  /** The server's own sentence, for a log — the screen says it in its own words. */
  message?: string;
  status: LicenseStatus;
}

@Injectable({ providedIn: 'root' })
export class LicenseApi {
  private readonly api = inject(ApiService);

  status(): Observable<LicenseStatus> {
    return this.api.get<LicenseStatus>('license');
  }

  /** The signed request to send for a licence (a JSON object, no secret in it). */
  activationRequest(): Observable<Record<string, unknown>> {
    return this.api.get<Record<string, unknown>>('license/activation-request');
  }

  /** Installs a licence file's text. The server refuses with `errors.license` = the state. */
  install(license: string): Observable<LicenseStatus> {
    return this.api.post<LicenseStatus>('license', { license });
  }

  /**
   * CANCELS the licence on this PC, before the laboratory moves to another: the
   * platform is told (online), and this server is read-only for good. `code` is
   * the laboratory's, typed to confirm.
   */
  release(code: string): Observable<ReleaseResult> {
    return this.api.post<ReleaseResult>('license/release', { code });
  }

  /** Asks the platform for this server's newest licence; installs it when newer. */
  refresh(): Observable<RefreshResult> {
    return this.api.post<RefreshResult>('license/refresh', {});
  }
}
