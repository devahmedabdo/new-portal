import { LocalizedText, ObjectId } from '../../../core/models/admin.models';

/** `apps/admin/src/modules/release-notes/FRONTEND.md`. */

export type ReleaseNoteState = 'draft' | 'published';
export type ReleaseNoteItemKind = 'new' | 'improved' | 'fixed';
export const RELEASE_NOTE_ITEM_KINDS: readonly ReleaseNoteItemKind[] = ['new', 'improved', 'fixed'];

export interface ReleaseNoteItem {
  kind: ReleaseNoteItemKind;
  text: LocalizedText;
}

export interface ReleaseNoteRow {
  _id: ObjectId;
  title: LocalizedText;
  summary?: Partial<LocalizedText>;
  items: ReleaseNoteItem[];
  /** `state`, never `status` — that word is the soft delete's. */
  state: ReleaseNoteState;
  publishedAt?: string;
  customers?: number;
  users?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ReleaseNotePayload {
  title: LocalizedText;
  summary?: Partial<LocalizedText>;
  items: ReleaseNoteItem[];
}

/** Who a publish would reach now. */
export interface ReleaseNoteAudience {
  customers: number;
  users: number;
}

export interface PublishedAnswer {
  _id: ObjectId;
  state: 'published';
  publishedAt: string;
  customers: number;
  users: number;
}
