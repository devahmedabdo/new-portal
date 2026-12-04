import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { PermissionsService } from '@space/core-permissions';

import { SuggestionsApi } from '../../modules/suggestions/data-access/suggestions.api';
import { PERM } from '../permissions/perm-keys';

const EVERY_MS = 10 * 60_000;

/**
 * How many laboratory suggestions nobody has looked at yet — the number beside
 * *Customer suggestions*. Asked when the shell opens, every ten minutes, and
 * after the page answers one.
 */
@Injectable({ providedIn: 'root' })
export class SuggestionCountsService {
  private readonly api = inject(SuggestionsApi);
  private readonly permissions = inject(PermissionsService);

  readonly fresh = signal(0);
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
    this.api.summary().subscribe({ next: (s) => this.fresh.set(s?.new ?? 0), error: () => undefined });
  }
}
