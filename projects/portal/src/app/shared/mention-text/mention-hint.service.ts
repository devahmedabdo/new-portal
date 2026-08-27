import { Injectable, Signal, inject, signal } from '@angular/core';

import { ApiService } from '../../core/http/api.service';

export interface MentionHint {
  id: number;
  name: string;
  email?: string;
  profile?: string | null;
}

/** `undefined` = never asked, `null` = asked and failed. */
export type MentionHintState = MentionHint | null | undefined;

/**
 * Backs the hover card on an `@mention`.
 *
 * Cached by user id and shared app-wide, because the same handful of people
 * are mentioned over and over across a ticket timeline and the notification
 * feed. Without it, every re-render of a comment list would re-request the
 * same faces — which is what the legacy `RetmService.helpers` object was
 * working around, less formally.
 *
 * Requests are deduped: a second hover while the first is still in flight
 * joins it rather than starting another.
 */
@Injectable({ providedIn: 'root' })
export class MentionHintService {
  private readonly api = inject(ApiService);

  private readonly cache = new Map<number, ReturnType<typeof signal<MentionHintState>>>();
  private readonly inflight = new Set<number>();

  /** The card reads this; it starts `undefined` and fills in on first hover. */
  hint(id: number): Signal<MentionHintState> {
    return this.slot(id).asReadonly();
  }

  /** Called on hover. Cheap and idempotent once a hint has resolved. */
  load(id: number | null): void {
    if (!id || this.inflight.has(id)) return;

    const slot = this.slot(id);
    if (slot() !== undefined) return;

    this.inflight.add(id);
    this.api.get<MentionHint>(`helpers/hint/user/${id}`).subscribe({
      next: (hint) => {
        slot.set(hint ?? null);
        this.inflight.delete(id);
      },
      // A missing user is a normal outcome — the card falls back to the name
      // already in the comment text.
      error: () => {
        slot.set(null);
        this.inflight.delete(id);
      },
    });
  }

  private slot(id: number) {
    let slot = this.cache.get(id);
    if (!slot) {
      slot = signal<MentionHintState>(undefined);
      this.cache.set(id, slot);
    }
    return slot;
  }
}
