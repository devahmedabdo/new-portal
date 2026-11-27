import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { PermissionsService } from '@space/core-permissions';

import { ErrorReportsApi } from '../../modules/error-reports/data-access/error-reports.api';
import { PERM } from '../permissions/perm-keys';

/** How often the sidebar asks again while the portal is open. */
const EVERY_MS = 5 * 60_000;

/**
 * How many errors are open — the number beside *Errors* in the sidebar, so a
 * new failure at a customer is seen without going to look for it.
 *
 * Asked when the shell opens (for an operator who may see the reports), every
 * five minutes after, and at once after the Errors page changes one.
 */
@Injectable({ providedIn: 'root' })
export class ErrorCountsService {
  private readonly api = inject(ErrorReportsApi);
  private readonly permissions = inject(PermissionsService);

  /** Open errors; 0 until known, and for an operator without the grant. */
  readonly open = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;

  /** Starts asking while `destroyRef`'s owner — the shell — lives. */
  watch(destroyRef: DestroyRef): void {
    if (this.timer || !this.permissions.has(PERM.errorReportsView)) return;
    this.refresh();
    this.timer = setInterval(() => this.refresh(), EVERY_MS);
    destroyRef.onDestroy(() => {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    });
  }

  refresh(): void {
    if (!this.permissions.has(PERM.errorReportsView)) return;
    this.api.summary().subscribe({
      next: (summary) => this.open.set(summary?.open ?? 0),
      error: () => undefined,
    });
  }
}
