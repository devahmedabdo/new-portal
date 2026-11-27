import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { PermissionsService } from '@space/core-permissions';

import { SiteLeadsApi } from '../../modules/site-leads/data-access/site-leads.api';
import { PERM } from '../permissions/perm-keys';

const EVERY_MS = 5 * 60_000;

/**
 * How many demo requests nobody has called yet — the number beside *Demo
 * requests* in the sidebar, so a lab asking for a demo is not left waiting.
 * Asked when the shell opens, every five minutes, and after the page changes one.
 */
@Injectable({ providedIn: 'root' })
export class LeadCountsService {
  private readonly api = inject(SiteLeadsApi);
  private readonly permissions = inject(PermissionsService);

  readonly fresh = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;

  watch(destroyRef: DestroyRef): void {
    if (this.timer || !this.permissions.has(PERM.siteLeadsView)) return;
    this.refresh();
    this.timer = setInterval(() => this.refresh(), EVERY_MS);
    destroyRef.onDestroy(() => {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    });
  }

  refresh(): void {
    if (!this.permissions.has(PERM.siteLeadsView)) return;
    this.api.summary().subscribe({ next: (s) => this.fresh.set(s?.new ?? 0), error: () => undefined });
  }
}
