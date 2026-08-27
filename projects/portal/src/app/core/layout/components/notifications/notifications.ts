import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Btn, Color, Icon, Loading, Popup, Tone } from '@space-ui/ui';

import { MentionText } from '../../../../shared/mention-text/mention-text';
import { TimeAgoPipe } from '../../../../shared/time-ago.pipe';
import { HdNotification, NotificationsService } from './notifications.service';

/**
 * The notification bell — the RETM dashboard's panel, on this API's data.
 *
 * The unread feed is fetched once on construction rather than on first open,
 * so the badge is right the moment the shell paints; opening the panel then
 * has something to show immediately and only refreshes in the background.
 *
 * Row bodies are prebuilt messages that may carry mention markup, so they go
 * through `<app-mention-text>` — never `innerHTML` — which also gives each
 * `@name` its hover card.
 *
 * There is no live push yet. The legacy header held a Pusher/laravel-echo
 * private channel; this workspace ships socket.io, a different protocol.
 */
@Component({
  selector: 'app-notifications',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Popup, Btn, Icon, Loading, Tone, MentionText, TimeAgoPipe],
  template: `
    <sa-popup *transloco="let t" #panel [width]="340" [auto_close]="false">
      <sa-btn
        popup-trigger
        icon="bell"
        variant="link"
        classes="!rounded-full"
        [icon_size]="24"
        [notify]="notifications.unreadCount()"
        (clicked)="onOpen()"
      ></sa-btn>

      <div class="font-medium">
        <!-- tabs -->
        <div class="flex gap-2 border-b border-edge text-sm">
          @for (tab of tabs; track tab) {
            <span
              class="block cursor-pointer border-b border-current p-2 {{
                notifications.tab() === tab ? 'text-success-500 dark:text-success-400' : 'border-transparent'
              }}"
              (click)="notifications.selectTab(tab)"
            >
              {{ t(tab === 'unread' ? 'hd.notifications.unread' : 'common.all') }}
            </span>
          }
        </div>

        <div class="my-2 flex max-h-64 flex-col gap-2 overflow-auto">
          @if (notifications.loading() && !notifications.items().length) {
            <sa-loading ></sa-loading>
          } @else {
            @for (item of notifications.items(); track $index) {
              <a
                class="flex cursor-pointer gap-2 rounded-lg p-2 hover:bg-panel-hover"
                (click)="activate(item, panel)"
              >
                <!--
                  A read row goes neutral whatever colour it was sent with —
                  the tint is what marks a row as still needing attention.
                -->
                <sa-tone
                  [color]="item.read_at ? 'neutral' : colorOf(item)"
                  classes="flex size-9 shrink-0 items-center justify-center rounded-full"
                >
                  <sa-icon [icon]="iconOf(item)" [size]="20"></sa-icon>
                </sa-tone>

                <span class="min-w-0 text-sm">
                  <app-mention-text [body]="item.data?.message"></app-mention-text>
                  <span class="mt-1 flex items-center justify-between gap-2">
                    <span class="grow text-xs text-ink-secondary">
                      {{ item.created_at | timeAgo }}
                    </span>
                    @if (item.read_at) {
                      <sa-icon icon="double-check" [size]="16" class="text-ink-muted"></sa-icon>
                    }
                  </span>
                </span>
              </a>
            } @empty {
              <div class="my-4 flex flex-col items-center gap-2 text-center">
                <span
                  class="flex size-9 items-center justify-center rounded-full bg-success-50 text-success-500 dark:bg-success-950 dark:text-success-300"
                >
                  <sa-icon icon="bell" [size]="20"></sa-icon>
                </span>
                <p class="font-semibold">
                  {{
                    notifications.tab() === 'unread'
                      ? t('hd.notifications.emptyUnread')
                      : t('hd.notifications.empty')
                  }}
                </p>
                <p class="text-sm text-ink-secondary">{{ t('hd.notifications.emptyHint') }}</p>
              </div>
            }
          }
        </div>

        <div class="flex items-center gap-2 empty:hidden">
          @if (notifications.hasMore() && notifications.items().length) {
            <sa-btn
              class="grow"
              classes="w-full"
              [loading]="notifications.loadingMore()"
              (clicked)="notifications.loadMore()"
            >
              {{ t('hd.notifications.loadMore') }}
            </sa-btn>
          }
          @if (notifications.tab() === 'unread' && notifications.items().length) {
            <sa-btn
              class="grow"
              classes="w-full"
              variant="semi-primary"
              (clicked)="notifications.markAllRead()"
            >
              {{ t('hd.notifications.markAllRead') }}
            </sa-btn>
          }
        </div>
      </div>
    </sa-popup>
  `,
})
export class Notifications {
  protected readonly notifications = inject(NotificationsService);
  private readonly router = inject(Router);

  protected readonly tabs = ['unread', 'all'] as const;

  constructor() {
    // Seeds the badge before the user ever opens the panel.
    this.notifications.refresh();
  }

  /** Re-checks in the background; whatever is cached stays on screen meanwhile. */
  protected onOpen(): void {
    this.notifications.refresh();
  }

  /**
   * Presentation is server-driven, same as the activity log: the row wears
   * whatever `data.style` says, and falls back when it says nothing.
   *
   * This replaced a client-side `type` → icon switch. That map had to be
   * edited every time the backend added a notification kind, and any kind it
   * did not know about silently came out as a generic bell.
   */
  protected iconOf(item: HdNotification): string {
    return item.data?.style?.icon || 'bell';
  }

  protected colorOf(item: HdNotification): Color {
    return (item.data?.style?.color as Color) || 'success';
  }

  protected activate(item: HdNotification, panel: Popup): void {
    const link = item.data?.link;
    if (!link) return;
    panel.close();
    void this.router.navigateByUrl(link);
  }
}
