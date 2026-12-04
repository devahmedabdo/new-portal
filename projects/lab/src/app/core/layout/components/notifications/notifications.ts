import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { DatePipe } from '@angular/common';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Router } from '@angular/router';
import { Badge, Btn, Icon, Loading } from '@space/ui';

import { AppNotification, NotificationsService } from './notifications.service';
import { ExportsService } from '../../../exports/exports.service';
import { DESKTOP_DOWNLOAD_URL, DesktopService, canUpdate } from '../../../desktop/desktop';

/**
 * The notification bell (API guide section 9).
 *
 * A LIS notification is a translation KEY plus params, never a prebuilt
 * string, so each row is rendered through transloco here. `data` makes the row
 * actionable — a finished export downloads on click instead of navigating.
 */
@Component({
  selector: 'app-notifications',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [OverlayModule, TranslocoDirective, Btn, Icon, Badge, Loading, DatePipe],
  template: `
    <ng-container *transloco="let t">
      <sa-btn icon="bell" variant="link" classes="!rounded-full" [icon_size]="24"
        [notify]="notifications.unreadCount()" [attr.aria-label]="t('lis.notifications.title')"
        cdkOverlayOrigin #trigger="cdkOverlayOrigin" (clicked)="toggle()"></sa-btn>

      <!--
        Pushed back onto the screen, 8px from its edges. On a phone the bell
        sits a little way in from the edge, and a panel hung from it ran off the
        far side: the CDK only picks among the positions it is given, and
        without push it settles for the one that shows the most — cut.
      -->
      <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="trigger"
        [cdkConnectedOverlayOpen]="open()" [cdkConnectedOverlayPositions]="positions"
        [cdkConnectedOverlayPush]="true" [cdkConnectedOverlayViewportMargin]="8"
        (overlayOutsideClick)="open.set(false)">
        <!-- 24rem, or the whole screen less those margins where that is narrower. -->
        <div class="w-[min(24rem,calc(100vw-1rem))] overflow-hidden rounded-xl border border-edge bg-panel shadow-xl"
          data-notifications-panel>

          <!-- Two TABS over one list (the owner, 2026-11-29: "tabs, not two buttons"); unread first, with its count. -->
          <header class="border-b border-edge px-4 pt-3">
            <span class="font-medium text-ink">{{ t('lis.notifications.title') }}</span>
            <div role="tablist" class="mt-2 flex gap-5" data-notifications-tabs>
              @for (tab of tabs; track tab) {
                <button type="button" role="tab" [attr.aria-selected]="notifications.tab() === tab"
                  class="-mb-px flex items-center gap-1.5 border-b-2 px-1 pb-2 text-sm font-medium transition"
                  [class]="notifications.tab() === tab
                    ? 'border-primary-600 text-primary-700 dark:text-primary-300'
                    : 'border-transparent text-ink-secondary hover:text-ink'"
                  [attr.data-notifications-tab]="tab" (click)="notifications.selectTab(tab)">
                  {{ tab === 'unread' ? t('lis.notifications.unread') : t('common.all') }}
                  @if (tab === 'unread' && notifications.unreadCount()) {
                    <span class="min-w-5 rounded-full bg-primary-600 px-1.5 text-center text-[11px] leading-5 text-on-brand">{{ notifications.unreadCount() }}</span>
                  }
                </button>
              }
            </div>
          </header>

          <!-- Short of the screen's height too, so the footer stays on it on a phone held sideways. -->
          <div class="max-h-[min(24rem,calc(100dvh-12rem))] overflow-y-auto overscroll-contain">
            @if (notifications.loading()) {
              <sa-loading></sa-loading>
            } @else {
              @for (item of notifications.items(); track item._id) {
                <!-- Something went wrong (WhatsApp refused a message, an export failed): in red, read or not. -->
                <button type="button"
                  class="flex w-full items-start gap-3 border-b border-edge px-4 py-3 text-start hover:bg-panel-secondary"
                  [class.border-s-4]="isError(item)" [class.border-s-error-500]="isError(item)"
                  [class.bg-error-50]="isError(item) && !item.is_read"
                  [attr.data-notification-error]="isError(item) || null"
                  (click)="activate(item)">
                  <sa-icon [icon]="iconOf(item)" [size]="20"
                    [class]="isError(item) ? 'text-error-600' : item.is_read ? 'text-ink-secondary' : 'text-brand'"></sa-icon>
                  <span class="min-w-0 flex-1">
                    <!-- A file name or an address in the params is one long word: it wraps rather than runs out. -->
                    <span class="block text-sm text-ink [overflow-wrap:anywhere]">{{ t(item.key, item.params) }}</span>
                    <span class="block text-xs text-ink-secondary">{{ item.createdAt | date:'short' }}</span>
                  </span>
                  @if (!item.is_read) {
                    <sa-badge color="primary" [full_rounded]="true">•</sa-badge>
                  }
                </button>
              } @empty {
                <p class="px-4 py-8 text-center text-sm text-ink-secondary">
                  {{ t('lis.notifications.empty') }}
                </p>
              }
            }
          </div>

          <footer class="flex flex-wrap items-center justify-between gap-2 border-t border-edge px-4 py-2">
            <sa-btn [disabled]="!notifications.unreadCount()" (clicked)="notifications.markAllRead()">
              {{ t('lis.notifications.markAllRead') }}
            </sa-btn>
            @if (notifications.hasMore()) {
              <sa-btn [loading]="notifications.loadingMore()" (clicked)="notifications.loadMore()">
                {{ t('lis.notifications.loadMore') }}
              </sa-btn>
            }
          </footer>
        </div>
      </ng-template>
    </ng-container>
  `,
})
export class Notifications {
  protected readonly notifications = inject(NotificationsService);
  private readonly exports = inject(ExportsService);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  private readonly desktop = inject(DesktopService);

  protected readonly open = signal(false);

  /**
   * Under the bell, lined up with whichever of its edges keeps the panel on
   * the screen — the end on a desktop, where the bell is in the corner; on a
   * phone neither fits and `push` moves it in. Never above: the bell is in the
   * page header, and there is nothing above it to open into.
   */
  protected readonly positions: ConnectedPosition[] = [
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 6 },
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 6 },
  ];

  protected readonly tabs = ['unread', 'all'] as const;

  /** Opens on "Unread" whenever something is unread: what arrived is the first thing seen. */
  protected toggle(): void {
    const next = !this.open();
    this.open.set(next);
    if (!next) return;
    if (this.notifications.unreadCount() && this.notifications.tab() !== 'unread') this.notifications.tab.set('unread');
    this.notifications.refresh();
  }

  /** Drawn in red: something the laboratory has to look at. */
  protected isError(item: AppNotification): boolean {
    return item.type === 'ERROR';
  }

  /** A rough icon from the key namespace — unknown keys keep the bell. */
  protected iconOf(item: AppNotification): string {
    if (this.isError(item)) return 'circle-error';
    if (item.data?.['kind'] === 'desktop-update') return 'cloud-download';
    if (item.data?.['kind'] === 'release-note') return 'star';
    if (item.key.includes('export')) return 'xls';
    if (item.key.includes('critical') || item.key.includes('alert')) return 'circle-warning';
    if (item.key.includes('result')) return 'edit-table';
    return 'bell';
  }

  /**
   * Click-through: `data` says what the notification is about. A finished
   * export downloads its workbook; anything carrying a visit opens it.
   */
  protected activate(item: AppNotification): void {
    this.notifications.markRead(item._id);

    // A new version of the desktop app (sent from the portal): where this app
    // can update itself, its Updates tab; anywhere else, the installer — a
    // browser downloads it, and a desktop app from before updates hands the
    // address to the system's browser.
    if (item.data?.['kind'] === 'desktop-update') {
      this.open.set(false);
      if (canUpdate(this.desktop.bridge)) {
        void this.router.navigate(['/this-pc'], { queryParams: { tab_url: 'updates' } });
      } else {
        const url = item.data['url'];
        window.open(typeof url === 'string' && url.startsWith('https://') ? url : DESKTOP_DOWNLOAD_URL, '_blank', 'noopener');
      }
      return;
    }

    // What's new in an update (published from the portal): the Updates page.
    if (item.data?.['kind'] === 'release-note') {
      this.open.set(false);
      void this.router.navigate(['/updates']);
      return;
    }

    const jobId = item.data?.['jobId'];
    if (typeof jobId === 'string') {
      this.exports.saveFile(jobId);
      return;
    }

    const visitId = item.data?.['visitId'];
    if (typeof visitId === 'string') {
      this.open.set(false);
      void this.router.navigate(['/visits'], { queryParams: { selected: visitId } });
      return;
    }

    // The platform answered a suggestion: that one, opened.
    if (item.data?.['kind'] === 'suggestion') {
      this.open.set(false);
      const suggestionId = item.data['suggestionId'];
      void this.router.navigate(['/suggestions'], typeof suggestionId === 'string' ? { queryParams: { open: suggestionId } } : {});
      return;
    }

    // A home visit a patient booked: the request, opened.
    if (item.data?.['kind'] === 'home-visit') {
      this.open.set(false);
      const requestId = item.data['requestId'];
      void this.router.navigate(['/home-visits'], typeof requestId === 'string' ? { queryParams: { open: requestId } } : {});
      return;
    }

    // A WhatsApp message refused with no visit behind it (a patient's sign-in code): the send log.
    if (item.data?.['kind'] === 'whatsapp-failed') {
      this.open.set(false);
      void this.router.navigate(['/whatsapp/messages']);
    }
  }
}
