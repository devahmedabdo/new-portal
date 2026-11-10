import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { OverlayModule } from '@angular/cdk/overlay';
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

      <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="trigger"
        [cdkConnectedOverlayOpen]="open()" (overlayOutsideClick)="open.set(false)">
        <div class="w-96 max-w-[90vw] overflow-hidden rounded-xl border border-edge bg-panel shadow-xl">

          <header class="flex items-center justify-between gap-2 border-b border-edge px-4 py-3">
            <span class="font-medium text-ink">{{ t('lis.notifications.title') }}</span>
            <span class="flex items-center gap-2">
              <sa-btn (clicked)="notifications.selectTab('unread')"
                [variant]="notifications.tab() === 'unread' ? 'primary' : ''">
                {{ t('lis.notifications.unread') }}
              </sa-btn>
              <sa-btn (clicked)="notifications.selectTab('all')"
                [variant]="notifications.tab() === 'all' ? 'primary' : ''">
                {{ t('common.all') }}
              </sa-btn>
            </span>
          </header>

          <div class="max-h-96 overflow-y-auto">
            @if (notifications.loading()) {
              <sa-loading></sa-loading>
            } @else {
              @for (item of notifications.items(); track item._id) {
                <button type="button"
                  class="flex w-full items-start gap-3 border-b border-edge px-4 py-3 text-start hover:bg-panel-secondary"
                  (click)="activate(item)">
                  <sa-icon [icon]="iconOf(item)" [size]="20"
                    [class]="item.is_read ? 'text-ink-secondary' : 'text-brand'"></sa-icon>
                  <span class="min-w-0 flex-1">
                    <span class="block text-sm text-ink">{{ t(item.key, item.params) }}</span>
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

          <footer class="flex items-center justify-between gap-2 border-t border-edge px-4 py-2">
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

  protected toggle(): void {
    const next = !this.open();
    this.open.set(next);
    if (next) this.notifications.refresh();
  }

  /** A rough icon from the key namespace — unknown keys keep the bell. */
  protected iconOf(item: AppNotification): string {
    if (item.data?.['kind'] === 'desktop-update') return 'cloud-download';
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

    const jobId = item.data?.['jobId'];
    if (typeof jobId === 'string') {
      this.exports.saveFile(jobId);
      return;
    }

    const visitId = item.data?.['visitId'];
    if (typeof visitId === 'string') {
      this.open.set(false);
      void this.router.navigate(['/visits'], { queryParams: { selected: visitId } });
    }
  }
}
