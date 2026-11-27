import { computed, inject, Injectable, signal } from '@angular/core';
import { Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';
import { ApiService } from '../../../services/api.service';
import { ObjectId } from '../../../models/lis.models';

/**
 * User notifications (API guide section 9).
 *
 * A LIS notification is TRANSLATION-KEY based, not a prebuilt string: the
 * server sends `key` + `params` and the client renders them through transloco.
 * `data` carries what makes the row actionable (a finished export's `jobId`,
 * the `module` it came from).
 *
 * The endpoints need authentication but no specific permission — they are
 * always scoped to the calling user.
 */

export interface AppNotification {
  _id: ObjectId;
  userId: ObjectId;
  /** i18n key, e.g. `notification.export.ready`. */
  key: string;
  /** Interpolation values for `key`. */
  params: Record<string, unknown>;
  /** Payload that makes the row actionable (`jobId`, `module`, …). */
  data: Record<string, unknown> | null;
  is_read: boolean;
  read_at: string | null;
  createdAt: string;
  /** How it is drawn — `ERROR` in red (a WhatsApp message refused, an export failed). Absent on rows from before. */
  type?: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
}

const PAGE_SIZE = 20;

@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly api = inject(ApiService);

  static readonly PATH = 'notifications';

  private readonly itemsState = signal<AppNotification[]>([]);
  private readonly unreadState = signal(0);
  private readonly pageState = signal(1);
  private readonly hasMoreState = signal(false);
  /** The feed has been read at least once (the bell was opened). */
  private readonly loadedState = signal(false);

  readonly items = this.itemsState.asReadonly();
  readonly unreadCount = this.unreadState.asReadonly();
  readonly hasMore = this.hasMoreState.asReadonly();
  readonly loading = signal(false);
  readonly loadingMore = signal(false);
  /** `unread` shows only what has not been read; `all` is the full feed. */
  readonly tab = signal<'unread' | 'all'>('unread');

  readonly hasUnread = computed(() => this.unreadState() > 0);

  // ----- REST ---------------------------------------------------------------

  list(query?: ListQuery): Observable<Paginated<AppNotification>> {
    return this.api.list<AppNotification>(NotificationsService.PATH, query);
  }

  unread(query?: ListQuery): Observable<Paginated<AppNotification>> {
    return this.api.list<AppNotification>(`${NotificationsService.PATH}/unread`, query);
  }

  // ----- feed ---------------------------------------------------------------

  /**
   * Bell opened, or the tab switched: reload the first page.
   *
   * `withCount` gates the separate `unread-count` call. A tab switch passes
   * false: both tabs are views of the same feed, so moving between them cannot
   * change how many are unread, and asking anyway made every tab click two
   * requests instead of one.
   */
  refresh(withCount = true): void {
    this.loading.set(true);
    this.pageState.set(1);
    this.fetch(1).subscribe({
      next: (page) => {
        this.itemsState.set(page.items);
        this.hasMoreState.set(hasMore(page, 1));
        this.loadedState.set(true);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
    if (withCount) this.refreshCount();
  }

  selectTab(tab: 'unread' | 'all'): void {
    if (this.tab() === tab) return;
    this.tab.set(tab);
    this.refresh(false);
  }

  loadMore(): void {
    if (!this.hasMoreState() || this.loadingMore()) return;
    const next = this.pageState() + 1;
    this.loadingMore.set(true);
    this.fetch(next).subscribe({
      next: (page) => {
        this.pageState.set(next);
        this.itemsState.update((items) => [...items, ...page.items]);
        this.hasMoreState.set(hasMore(page, next));
        this.loadingMore.set(false);
      },
      error: () => this.loadingMore.set(false),
    });
  }

  /** Badge count, cheap enough to call on app start and after every change. */
  refreshCount(): void {
    this.api
      .get<{ count: number }>(`${NotificationsService.PATH}/unread-count`)
      .subscribe({ next: ({ count }) => this.unreadState.set(count) });
  }

  markRead(id: ObjectId): void {
    const item = this.itemsState().find((n) => n._id === id);
    if (!item || item.is_read) return;

    // Optimistic: the row is already read on screen before the round trip.
    this.patchRow(id, { is_read: true, read_at: new Date().toISOString() });
    this.unreadState.update((count) => Math.max(0, count - 1));
    if (this.tab() === 'unread') {
      this.itemsState.update((items) => items.filter((n) => n._id !== id));
    }

    this.api.patch(`${NotificationsService.PATH}/${id}/read`, {}).subscribe({
      error: () => this.refresh(),
    });
  }

  markAllRead(): void {
    if (!this.unreadState()) return;
    const now = new Date().toISOString();
    this.itemsState.update((items) =>
      this.tab() === 'unread'
        ? []
        : items.map((n) => (n.is_read ? n : { ...n, is_read: true, read_at: now })),
    );
    this.unreadState.set(0);
    this.api.patch(`${NotificationsService.PATH}/read-all`, {}).subscribe({
      error: () => this.refresh(),
    });
  }

  /**
   * A `notification.created` socket event arrived. Normally the payload is the
   * user's own full row: the badge bumps and the feed gets it locally, no
   * refetch — once, even if the same row arrives twice.
   *
   * Anything else — an array (what `sendToUsers` sent before it was fixed), a
   * branch or tenant broadcast with no `_id` — is not drawn as a row: it would
   * be one broken entry. The server is asked again instead.
   */
  push(payload: unknown): void {
    if (!isRow(payload)) {
      this.refreshCount();
      if (this.loadedState()) this.refresh(false);
      return;
    }
    if (this.itemsState().some((n) => n._id === payload._id)) return;
    if (!payload.is_read) this.unreadState.update((count) => count + 1);
    // Shown in the open feed unless it is the "unread" tab and the row is read.
    if (this.tab() === 'all' || !payload.is_read) this.itemsState.update((items) => [payload, ...items]);
  }

  private fetch(page: number): Observable<Paginated<AppNotification>> {
    const query: ListQuery = { page, limit: PAGE_SIZE };
    return this.tab() === 'unread' ? this.unread(query) : this.list(query);
  }

  private patchRow(id: ObjectId, patch: Partial<AppNotification>): void {
    this.itemsState.update((items) =>
      items.map((n) => (n._id === id ? { ...n, ...patch } : n)),
    );
  }
}

/** One complete notification row — what the bell can draw as it is. */
export function isRow(payload: unknown): payload is AppNotification {
  const row = payload as Partial<AppNotification> | null;
  return !!row && typeof row === 'object' && !Array.isArray(row) && typeof row._id === 'string' && typeof row.key === 'string';
}

function hasMore(page: Paginated<AppNotification>, current: number): boolean {
  const pagination = page.pagination;
  if (!pagination || pagination.mode !== 'full') return page.items.length === PAGE_SIZE;
  return current * pagination.per < pagination.total;
}
