import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { PermissionsService } from '@space/core-permissions';

import { LabSitesApi } from '../../modules/lab-sites/data-access/lab-sites.api';
import { PERM } from '../permissions/perm-keys';

const EVERY_MS = 30 * 60_000;

/**
 * How many laboratory pages are past their free (or paid) year and still on the
 * internet — the number beside *Lab websites*, so the operator learns a year has
 * passed without looking (the owner, 2026-11-29). Asked when the shell opens,
 * every half hour, and after the page changes one.
 */
@Injectable({ providedIn: 'root' })
export class SiteCountsService {
  private readonly api = inject(LabSitesApi);
  private readonly permissions = inject(PermissionsService);

  readonly due = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;

  watch(destroyRef: DestroyRef): void {
    if (this.timer || !this.permissions.has(PERM.tenantsView)) return;
    this.refresh();
    this.timer = setInterval(() => this.refresh(), EVERY_MS);
    destroyRef.onDestroy(() => {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    });
  }

  refresh(): void {
    if (!this.permissions.has(PERM.tenantsView)) return;
    this.api.summary().subscribe({ next: (s) => this.due.set(s?.due ?? 0), error: () => undefined });
  }
}
