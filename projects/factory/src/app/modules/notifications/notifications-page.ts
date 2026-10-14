import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Badge, Btn, Icon, Loading, Option, Select } from '@space/ui';

import {
  NotificationCategory,
  NotificationRow,
} from '../../core/models/erp.models';
import {
  NotificationListQuery,
  NotificationsApi,
} from '../../core/services/notifications.api';
import { NotificationAlertService } from '../../core/services/notification-alert.service';
import { NotificationCenterService } from '../../core/services/notification-center.service';

/**
 * The tabs, and they are the whole design of this screen.
 *
 * "All" is a log. **"Action required" is the reason this page exists**: a
 * factory employee opening their inbox is asking "what must I do", and an
 * interface that answers with everything that has ever happened has not
 * answered. So work comes first and history comes last.
 */
const TABS = [
  { id: 'actionable', query: { actionableOnly: true } },
  { id: 'unread', query: { unreadOnly: true } },
  { id: 'approvals', query: { notificationType: 'approval_required' } },
  { id: 'warnings', query: { notificationType: 'warning' } },
  { id: 'system', query: { category: 'system' } },
  { id: 'all', query: {} },
] as const;

type TabId = (typeof TABS)[number]['id'];

/**
 * The work inbox (`/notifications`).
 *
 * The bell's panel shows the last twelve; this is everything, filtered, paged,
 * and the only place to go back through what was already dealt with.
 *
 * ## It opens on WORK, not on history
 *
 * The default tab is "action required", because that is the question somebody
 * has when they click "see all". Section 36's final requirement is that this be
 * a work inbox rather than a notification list, and a screen whose first view
 * is a reverse-chronological log of everything is the latter however many
 * filters it offers.
 *
 * ## Filtering happens on the SERVER
 *
 * Every filter is a query parameter, so filtering and paging compose. Filtering
 * a page client-side would show "3 of 240" on a filter that matched nine
 * things — the classic bug where the count is right and the rows are wrong.
 *
 * ## NO PERMISSION GUARDS THIS ROUTE
 *
 * Deliberate: every endpoint behind it is scoped to the signed-in user by the
 * token, so the messages here are the reader's own. A grantable code on your own
 * inbox would mean an administrator could lock you out of things addressed to
 * you.
 */
@Component({
  selector: 'app-notifications-page',
  templateUrl: './notifications-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    FormsModule,
    RouterLink,
    Btn,
    Badge,
    Icon,
    Alert,
    Loading,
    Select,
    Option,
  ],
})
export class NotificationsPage implements OnInit {
  private readonly alerts = inject(NotificationAlertService);

  /**
   * Whether the arrival chime is silenced on this machine.
   *
   * The switch used to live in the bell. The bell now carries the door to this
   * screen instead, and the switch came with it — it belongs beside the rest of
   * "how notifications reach me" rather than one level further in, under
   * preferences, which is per account rather than per machine.
   */
  protected readonly muted = this.alerts.muted;

  protected toggleMute(): void {
    this.alerts.toggleMute();
  }

  protected readonly TABS = TABS;

  protected readonly rows = signal<NotificationRow[]>([]);
  protected readonly unread = signal(0);
  protected readonly total = signal(0);
  protected readonly page = signal(1);
  protected readonly pages = signal(1);
  protected readonly loading = signal(true);

  protected readonly tab = signal<TabId>('actionable');
  /** The secondary filters, which compose with whichever tab is open. */
  protected category = '';
  protected priority = '';

  protected readonly categories: NotificationCategory[] = [
    'production',
    'purchasing',
    'inventory',
    'quality',
    'sales',
    'accounting',
    'hr',
    'weighbridge',
    'maintenance',
    'devices',
    'system',
    'security',
  ];

  private readonly api = inject(NotificationsApi);
  private readonly center = inject(NotificationCenterService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** Whether the current view is about outstanding work rather than history. */
  protected readonly showingWork = computed(
    () => this.tab() === 'actionable' || this.tab() === 'approvals',
  );

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);

    const tab = TABS.find((entry) => entry.id === this.tab()) ?? TABS[0];

    const query: NotificationListQuery = {
      page: this.page(),
      limit: 20,
      ...tab.query,
      ...(this.category ? { category: this.category } : {}),
      ...(this.priority ? { priority: this.priority } : {}),
    };

    this.api
      .list(query)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.rows.set(result.data);
          this.unread.set(result.unread);
          this.total.set(result.pagination.total);
          this.pages.set(result.pagination.pages);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  /** Any filter change resets to page one — page 7 of a new filter is nothing. */
  protected select(tab: TabId): void {
    this.tab.set(tab);
    this.page.set(1);
    this.load();
  }

  protected onFilterChange(): void {
    this.page.set(1);
    this.load();
  }

  protected goToPage(page: number): void {
    if (page < 1 || page > this.pages()) return;
    this.page.set(page);
    this.load();
  }

  /**
   * Reading it and following it are one gesture — as in the bell's panel.
   *
   * Acknowledgement is NOT part of it: opening the screen is not the same as
   * having dealt with the thing, and collapsing the two would make the
   * distinction decorative. It has its own button.
   */
  protected open(row: NotificationRow): void {
    if (!row.isRead) {
      this.center.markRead(String(row._id));
      this.rows.update((rows) =>
        rows.map((item) => (item._id === row._id ? { ...item, isRead: true } : item)),
      );
      this.unread.update((count) => Math.max(0, count - 1));
    }

    if (row.link) void this.router.navigateByUrl(row.link);
  }

  /**
   * "I have dealt with this."
   *
   * The gesture that clears a work item, and the reason the inbox can be
   * trusted: everything still showing under "action required" is genuinely
   * outstanding, because the only way off that list is to say so.
   */
  protected acknowledge(row: NotificationRow, event: Event): void {
    event.stopPropagation();
    this.center.acknowledge(String(row._id));
    // Reloaded rather than patched locally: on the "action required" tab the
    // row should LEAVE, and a local patch would leave it sitting there looking
    // finished while still being counted as work.
    setTimeout(() => this.load(), 150);
  }

  protected markAllRead(): void {
    this.center.markAllRead();
    setTimeout(() => this.load(), 150);
  }

  protected dismiss(row: NotificationRow, event: Event): void {
    event.stopPropagation();
    this.center.dismiss(String(row._id));
    setTimeout(() => this.load(), 150);
  }

  /** Still asking for something. */
  protected isActionable(row: NotificationRow): boolean {
    return (
      (row.notificationType === 'action_required' ||
        row.notificationType === 'approval_required') &&
      (row.notificationStatus === 'unread' || row.notificationStatus === 'read')
    );
  }

  /** Whether to offer the acknowledge button on this row. */
  protected canAcknowledge(row: NotificationRow): boolean {
    return !!row.requiresAcknowledgement && this.isActionable(row);
  }

  protected isUrgent(row: NotificationRow): boolean {
    return row.priority === 'urgent';
  }

  /**
   * Whether the row is finished with, however it got there.
   *
   * Acknowledged, cancelled by the event that resolved it, or lapsed — all
   * three are "no longer asking", and the screen greys them identically. The
   * difference between them matters to an auditor, not to somebody triaging.
   */
  protected isSettled(row: NotificationRow): boolean {
    return (
      row.notificationStatus === 'acknowledged' ||
      row.notificationStatus === 'cancelled' ||
      row.notificationStatus === 'expired'
    );
  }
}
