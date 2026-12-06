import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { PermissionsService } from '@space/core-permissions';

import { WhatsappApi } from '../../modules/whatsapp/data-access/whatsapp.api';
import { PERM } from '../permissions/perm-keys';

/** A minute: somebody who just wrote should not wait five for anyone to notice. */
const EVERY_MS = 60_000;

/**
 * How many WhatsApp chats have something unread — the number beside
 * *WhatsApp conversations* in the sidebar. Asked when the shell opens, every
 * minute, and whenever the conversations page reads a chat.
 */
@Injectable({ providedIn: 'root' })
export class WhatsappCountsService {
  private readonly api = inject(WhatsappApi);
  private readonly permissions = inject(PermissionsService);

  readonly unread = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;

  watch(destroyRef: DestroyRef): void {
    if (this.timer || !this.permissions.has(PERM.whatsappView)) return;
    this.refresh();
    this.timer = setInterval(() => this.refresh(), EVERY_MS);
    destroyRef.onDestroy(() => {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    });
  }

  refresh(): void {
    if (!this.permissions.has(PERM.whatsappView)) return;
    this.api.summary().subscribe({ next: (s) => this.unread.set(s?.unread ?? 0), error: () => undefined });
  }
}
