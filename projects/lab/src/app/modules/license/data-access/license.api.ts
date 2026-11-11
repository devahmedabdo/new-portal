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
  license: {
    licenseId: string;
    laboratory: { id: string; code: string; name: string };
    edition: 'offline-standalone' | 'offline-host';
    expiresAt: string | null;
    graceDays: number;
    features: string[] | 'all';
    limits: { maxDevices?: number; users?: number; branches?: number };
  } | null;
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

  /** Asks the platform for this server's newest licence; installs it when newer. */
  refresh(): Observable<RefreshResult> {
    return this.api.post<RefreshResult>('license/refresh', {});
  }
}
