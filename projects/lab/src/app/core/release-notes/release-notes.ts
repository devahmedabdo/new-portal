import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../services/api.service';

/**
 * The platform's "what's new" — written in the portal, published to every
 * laboratory (`apps/admin/src/modules/release-notes/FRONTEND.md`). Any
 * signed-in user reads them; no permission.
 */

export type ReleaseNoteItemKind = 'new' | 'improved' | 'fixed';
export const RELEASE_NOTE_ITEM_KINDS: readonly ReleaseNoteItemKind[] = ['new', 'improved', 'fixed'];

export interface ReleaseNote {
  _id: string;
  title: { ar: string; en: string };
  summary?: { ar?: string; en?: string };
  items: { kind: ReleaseNoteItemKind; text: { ar: string; en: string } }[];
  publishedAt: string;
}

@Injectable({ providedIn: 'root' })
export class ReleaseNotesApi {
  private readonly api = inject(ApiService);

  /** Every published note, newest first — the Updates page. */
  list(): Observable<ReleaseNote[]> {
    return this.api.get<ReleaseNote[]>('release-notes');
  }

  /** The ones this user has not been shown yet. */
  unseen(): Observable<ReleaseNote[]> {
    return this.api.get<ReleaseNote[]>('release-notes/unseen');
  }

  /**
   * Shown up to `upTo` — the newest note the window showed, NOT the time of
   * the click: a note published while the window was open still opens next time.
   */
  markSeen(upTo: string): Observable<unknown> {
    return this.api.post('release-notes/seen', { upTo });
  }
}

/** The newest `publishedAt` among the notes (ISO strings compare as dates). */
export function newestPublished(notes: readonly ReleaseNote[]): string | null {
  return notes.reduce<string | null>((max, note) => (!max || note.publishedAt > max ? note.publishedAt : max), null);
}
