import { Injectable, computed, inject, signal } from '@angular/core';

import { ApiService } from '../../../http/api.service';
import { HdList } from '../../../models/hd.models';

/**
 * One row of `GET profile/notifications`.
 *
 * Unlike the tenant dashboard — where the server sends a translation key plus
 * params — this API sends a prebuilt message. It may carry inline mention
 * markup (`<b i='12'>@Name</b>`), so it must be rendered through
 * `<app-mention-text>` and never as HTML.
 */
export interface HdNotification {
  id?: number | string;
  data: {
    message: string;
    /** Router URL to open when the row is clicked. */
    link?: string;
    type?: 'mention' | 'ticket' | string;
    /**
     * How the row presents itself, chosen by the server. Both halves fall back
     * (`bell` / `success`), so a notification kind the backend invents later
     * still renders without a frontend release.
     */
    style?: { icon?: string | null; color?: string | null } | null;
  };
  read_at: string | null;
  created_at: string;
}

type Tab = 'unread' | 'all';

/**
 * The notification feed.
 *
 * The API offers three endpoints and no unread-count of its own, so the badge
 * is the length of the unread page — accurate up to a page, which is what the
 * legacy header showed too.
 *
 * `GET profile/notifications/read` is a marker action despite being a GET;
 * that is the API's shape, not a mistake here.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly api = inject(ApiService);

  private static readonly BASE = 'profile/notifications';

  private readonly itemsState = signal<HdNotification[]>([]);
  private readonly unreadState = signal(0);
  private readonly pageState = signal(1);
  private readonly hasMoreState = signal(false);

  readonly items = this.itemsState.asReadonly();
  readonly unreadCount = this.unreadState.asReadonly();
  readonly hasMore = this.hasMoreState.asReadonly();
  readonly loading = signal(false);
  readonly loadingMore = signal(false);
  readonly tab = signal<Tab>('unread');

  readonly hasUnread = computed(() => this.unreadState() > 0);

  /**
   * Reload from the top. Called once on startup to seed the badge, then again
   * whenever the panel opens or the tab changes.
   *
   * On the unread tab the response IS the count, so no second request is ever
   * made there. On the all tab the count is a separate endpoint — and
   * `withCount` is what keeps it from being asked for on every tab switch.
   */
  refresh(withCount = true): void {
    this.loading.set(true);
    this.pageState.set(1);
    const unreadTab = this.tab() === 'unread';

    this.fetch(1).subscribe({
      next: (page) => {
        this.itemsState.set(page.items ?? []);
        this.hasMoreState.set(this.moreAfter(page, 1));
        this.loading.set(false);
        if (unreadTab) this.unreadState.set(this.countOf(page));
      },
      error: () => this.loading.set(false),
    });

    if (withCount && !unreadTab) this.refreshCount();
  }

  selectTab(tab: Tab): void {
    if (this.tab() === tab) return;
    this.tab.set(tab);
    // The other feed is a different list: drop this one so the panel shows its
    // spinner rather than the old rows under a stale "load more".
    this.itemsState.set([]);
    this.hasMoreState.set(false);

    // No count with it. Both tabs are views of the same feed, so moving between
    // them cannot change how many are unread — asking again was a second
    // request on every click of the `all` tab, for an answer already on screen.
    this.refresh(false);
  }

  loadMore(): void {
    // Only the `all` feed is paginated; `unread` returns a single batch.
    if (!this.hasMoreState() || this.loadingMore()) return;
    const next = this.pageState() + 1;
    this.loadingMore.set(true);

    this.fetch(next).subscribe({
      next: (page) => {
        this.pageState.set(next);
        this.itemsState.update((items) => [...items, ...(page.items ?? [])]);
        this.hasMoreState.set(this.moreAfter(page, next));
        this.loadingMore.set(false);
      },
      error: () => this.loadingMore.set(false),
    });
  }

  /**
   * A live arrival from the socket.
   *
   * Prepended rather than refetched: the badge and the panel have to be
   * right the instant the push lands, and the next `refresh()` reconciles
   * against the server anyway. It belongs at the top of both feeds — it is
   * unread, and it is the newest thing there is.
   */
  push(entry: HdNotification): void {
    this.itemsState.update((items) => [entry, ...items]);
    if (!entry.read_at) this.unreadState.update((count) => count + 1);
  }

  /** Badge count, cheap enough to call on app start and after every change. */
  refreshCount(): void {
    this.api.get<HdList<HdNotification> | HdNotification[]>(`${NotificationsService.BASE}/unread`).subscribe({
      next: (response) => {
        const items = Array.isArray(response) ? response : (response?.items ?? []);
        this.unreadState.set(items.length);
      },
    });
  }

  markAllRead(): void {
    if (!this.unreadState()) return;

    const now = new Date().toISOString();
    this.itemsState.update((items) =>
      this.tab() === 'unread' ? [] : items.map((n) => (n.read_at ? n : { ...n, read_at: now })),
    );
    this.unreadState.set(0);

    this.api.get(`${NotificationsService.BASE}/read`).subscribe({
      // Put the real state back if the server disagreed.
      error: () => this.refresh(),
    });
  }

  private fetch(page: number) {
    const path =
      this.tab() === 'unread'
        ? `${NotificationsService.BASE}/unread`
        : NotificationsService.BASE;

    return this.api.list<HdNotification>(path, { page });
  }

  /**
   * How many are unread.
   *
   * Prefers a server-supplied total — the endpoint may answer
   * `{ items, unread, total }` — and falls back to the page length, which is
   * accurate up to one page. That is what the legacy header showed too.
   */
  private countOf(page: unknown): number {
    const body = page as { raw?: Record<string, unknown>; items?: unknown[] };
    const raw = (body?.raw ?? body) as Record<string, unknown>;
    const reported = raw?.['unread'] ?? raw?.['total'];
    return typeof reported === 'number' ? reported : (body?.items?.length ?? 0);
  }

  /** `unread` has no envelope, so it never reports more. */
  private moreAfter(page: { items: unknown[]; pagination: unknown }, current: number): boolean {
    const pagination = page.pagination as { mode?: string; per?: number; total?: number } | null;
    if (!pagination || pagination.mode !== 'full') return false;
    return current * (pagination.per ?? 0) < (pagination.total ?? 0);
  }
}
