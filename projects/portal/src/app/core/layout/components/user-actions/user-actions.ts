import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ThemeService } from '@space-core-bootstrap';
import { Icon, MenuItem, Popup, Selection, ToastService } from '@space-ui/ui';

import { AuthService } from '../../../auth/auth.service';

/**
 * The signed-in user's menu — identity, dark mode, refresh, sign out.
 *
 * It lives in the header and only there. The sidebar variant is gone: the
 * header has room, and duplicating the control meant two places to keep in
 * step for no gain.
 *
 * Dark mode sits inside the menu rather than as its own header button, the way
 * the RETM dashboard does it — a preference you set once does not deserve
 * permanent chrome.
 *
 * Two deliberate differences from the dashboard's version:
 * - the second line is the user's own login, not a tenant name; a HelpDesk
 *   session has no tenant, and a blank line reads as a bug;
 * - there is no "sign out everywhere". This API issues one token per session
 *   and has no refresh tokens to revoke, so the action would be a lie.
 */
@Component({
  selector: 'user-actions',
  imports: [Popup, Icon, MenuItem, Selection, TranslocoDirective, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sa-popup *transloco="let t" #menu [auto_close]="false" header_class="block" [width]="256">
      <button popup-trigger class="flex items-center gap-1 cursor-pointer group text-ink-secondary">
        @if (avatarUrl(); as url) {
          <img
            [src]="url"
            [attr.alt]="userName()"
            class="size-9 shrink-0 rounded-full object-cover"
            (error)="avatarFailed.set(true)"
          />
        } @else {
          <span
            class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-50 dark:bg-primary-950 text-sm font-medium text-primary-700 dark:text-primary-300"
          >
            {{ initial() }}
          </span>
        }
        <sa-icon icon="down" class="group-hover:text-success-500" [size]="18"></sa-icon>
      </button>

      <!-- Identity first: a support console must never leave "who am I" ambiguous. -->
      <div class="border-b border-edge px-3 py-2">
        <span class="block truncate font-medium">{{ userName() }}</span>
        <span class="block truncate text-xs text-ink-secondary">{{ userLogin() }}</span>
      </div>

      <menu-item icon="user-card" routerLink="/profile" (clicked)="menu.close()">
        {{ t('hd.profile.title') }}
      </menu-item>

      <!--
        The row toggles as a whole, so the switch is display-only — letting it
        handle its own click too would fire the toggle twice.
      -->
      <menu-item icon="moon" [divider]="true" (clicked)="toggleTheme()">
        {{ t('app.darkMode') }}
        <sa-selection
          end-selection
          size="s"
          class="pointer-events-none"
          [tabindex]="-1"
          [checked]="isDark()"
        ></sa-selection>
      </menu-item>

      <menu-item icon="reload" [loading]="refreshing()" (clicked)="refreshSession(menu)">
        {{ t('auth.refreshSession') }}
      </menu-item>

      <menu-item icon="logout" (clicked)="signOut()">{{ t('auth.logout') }}</menu-item>
    </sa-popup>
  `,
})
export class UserActions {
  private readonly auth = inject(AuthService);
  private readonly theme = inject(ThemeService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly refreshing = signal(false);
  /** Flips once the CDN image fails, so the initial takes over for good. */
  protected readonly avatarFailed = signal(false);

  protected readonly isDark = computed(() => this.theme.mode() === 'dark');

  protected readonly avatarUrl = computed(() =>
    this.avatarFailed() ? null : (this.auth.user()?.profile ?? null),
  );

  /** `name` is a plain string on this API — there is no `{ ar, en }` to pick from. */
  protected readonly userName = computed(() => {
    const user = this.auth.user();
    return user?.name || user?.username || '';
  });

  /** The API echoes no `username`, so the email is the identifying line. */
  protected readonly userLogin = computed(
    () => this.auth.user()?.username ?? this.auth.user()?.email ?? '',
  );

  protected readonly initial = computed(() => this.userName().charAt(0).toUpperCase() || '?');

  protected toggleTheme(): void {
    this.theme.set(this.isDark() ? 'light' : 'dark');
  }

  /**
   * Re-reads the user and their permissions. The menu stays open while it runs
   * — `menu-item` renders the spinner and swallows further clicks — and closes
   * once there is something to report.
   */
  protected refreshSession(menu: Popup): void {
    if (this.refreshing()) return;
    this.refreshing.set(true);

    this.auth
      .refresh()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.refreshing.set(false);
          menu.close();
          this.toaster.show({
            message: this.transloco.translate('auth.sessionRefreshed'),
            icon: 'circle-check',
            type: 'success',
          });
        },
        // The error interceptor already surfaced it.
        error: () => {
          this.refreshing.set(false);
          menu.close();
        },
      });
  }

  protected signOut(): void {
    this.auth.logout();
  }
}
