import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { PermissionsService } from '@space/core-permissions';

import { ProspectsApi } from '../../modules/prospects/data-access/prospects.api';
import { PERM } from '../permissions/perm-keys';

const EVERY_MS = 5 * 60_000;

/**
 * How many prospects are due a follow-up today — the number beside *Prospects*
 * in the sidebar, so a promised "I'll write again on Thursday" is not forgotten.
 * Asked when the shell opens, every five minutes, and after the page changes one.
 */
@Injectable({ providedIn: 'root' })
export class ProspectCountsService {
  private readonly api = inject(ProspectsApi);
  private readonly permissions = inject(PermissionsService);

  readonly due = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;

  watch(destroyRef: DestroyRef): void {
    if (this.timer || !this.permissions.has(PERM.prospectsView)) return;
    this.refresh();
    this.timer = setInterval(() => this.refresh(), EVERY_MS);
    destroyRef.onDestroy(() => {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    });
  }

  refresh(): void {
    if (!this.permissions.has(PERM.prospectsView)) return;
    this.api.summary().subscribe({ next: (s) => this.due.set(s?.due ?? 0), error: () => undefined });
  }
}
