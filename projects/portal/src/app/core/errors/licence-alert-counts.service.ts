import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { PermissionsService } from '@space/core-permissions';

import { LicenceAlertsApi } from '../../modules/licence-alerts/data-access/licence-alerts.api';
import { PERM } from '../permissions/perm-keys';

const EVERY_MS = 10 * 60_000;

/**
 * How many licence alerts wait — a laboratory that cancelled its licence on
 * its PC (reset its key), a licence seen from another PC (a copy) — the number
 * beside *Licence alerts* (the owner, 2026-11-29). Asked when the shell opens,
 * every ten minutes, and after the page answers one.
 */
@Injectable({ providedIn: 'root' })
export class LicenceAlertCountsService {
  private readonly api = inject(LicenceAlertsApi);
  private readonly permissions = inject(PermissionsService);

  readonly count = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;

  watch(destroyRef: DestroyRef): void {
    if (this.timer || !this.permissions.has(PERM.licencesView)) return;
    this.refresh();
    this.timer = setInterval(() => this.refresh(), EVERY_MS);
    destroyRef.onDestroy(() => {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    });
  }

  refresh(): void {
    if (!this.permissions.has(PERM.licencesView)) return;
    this.api.summary().subscribe({ next: (s) => this.count.set(s?.count ?? 0), error: () => undefined });
  }
}
