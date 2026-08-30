import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ThemeService } from '@space-core-bootstrap';
import { LangService } from '@space-core-translate';
import { ModalService } from '@space-ui/modal';
import { Icon, MenuItem, Popup, Selection, ToastService } from '@space-ui/ui';

import { AuthService } from '../../../auth/auth.service';
import { ChangePasswordModal } from '../../../../modules/auth/change-password-modal';

/**
 * The signed-in user's menu — identity, appearance, session, sign out.
 *
 * It lives in the header and only there. There is no sidebar variant: the
 * header has room at every width, and duplicating the control meant two places
 * to keep in step for no gain.
 *
 * Dark mode and language sit inside the menu rather than as their own header
 * buttons — a preference you set once does not deserve permanent chrome.
 *
 * Two things this menu keeps that the RETM version drops, because the ERP
 * genuinely has them:
 *
 * - "Sign out everywhere" (`POST /auth/logout-all`). The ERP issues refresh
 *   tokens and can revoke them all; an API without them would make the action
 *   a lie.
 * - "Change password" (`PATCH /auth/change-password`), the self-service flow
 *   and the intended way to replace the password the first-boot seed printed.
 *   Resetting somebody ELSE's password is a different action, on the users
 *   list, and keeping the two apart is why only the former is here.
 *
 * The avatar falls back to the user's initial. The ERP user object carries no
 * photo field — see `apps/erp/src/modules/users/FRONTEND.md` — so the fallback
 * is what renders today; `avatarUrl()` is the single place to bind a real one.
 */
@Component({
  selector: 'app-user-menu',
  imports: [Popup, Icon, MenuItem, Selection, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sa-popup *transloco="let t" #menu [auto_close]="false" header_class="block" [width]="256">
      <button popup-trigger class="group flex cursor-pointer items-center gap-1 text-ink-secondary">
        @if (avatarUrl(); as url) {
          <img
            [src]="url"
            [attr.alt]="userName()"
            class="size-9 shrink-0 rounded-full object-cover"
            (error)="avatarFailed.set(true)"
          />
        } @else {
          <span
            class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-50 text-sm font-medium text-primary-700 dark:bg-primary-950 dark:text-primary-300"
          >
            {{ initial() }}
          </span>
        }
        <sa-icon icon="down" class="group-hover:text-success-500" [size]="18"></sa-icon>
      </button>

      <!--
        Identity first: a shared shop-floor terminal must never leave "who am I
        signed in as" ambiguous. The lab dashboard shows the tenant on this
        second line; the ERP is a single installation with no tenant, so the
        username is what actually distinguishes one session from another.
      -->
      <div class="border-b border-edge px-3 py-2">
        <span class="block truncate font-medium">{{ userName() }}</span>
        <span class="block truncate text-xs text-ink-secondary">{{ userLogin() }}</span>
      </div>

      <!--
        The row toggles as a whole, so each switch is display-only — letting it
        handle its own click too would fire the toggle twice.
      -->
      <menu-item icon="moon" (clicked)="toggleTheme()">
        {{ t('app.darkMode') }}
        <sa-selection
          end-selection
          size="s"
          class="pointer-events-none"
          [tabindex]="-1"
          [checked]="isDark()"
        ></sa-selection>
      </menu-item>

      <!--
        Switching language reloads the page: server responses (error messages,
        lookup labels) are localized from the x-lang header, so already-loaded
        data would otherwise stay in the previous language.
      -->
      <menu-item icon="lang" [divider]="true" (clicked)="toggleLang()">
        {{ t('app.language') }}
        <span end-badge class="text-xs text-ink-secondary">{{ otherLangLabel() }}</span>
      </menu-item>

      <menu-item icon="reload" [loading]="refreshing()" (clicked)="refreshSession(menu)">
        {{ t('auth.refreshSession') }}
      </menu-item>

      <menu-item icon="lock-password" (clicked)="changePassword(menu)">
        {{ t('auth.changePassword') }}
      </menu-item>

      <menu-item icon="logout" [divider]="true" (clicked)="signOut()">
        {{ t('auth.logout') }}
      </menu-item>
      <menu-item icon="unlock" (clicked)="signOutEverywhere()">
        {{ t('auth.logoutAll') }}
      </menu-item>
    </sa-popup>
  `,
})
export class UserMenu {
  private readonly auth = inject(AuthService);
  private readonly lang = inject(LangService);
  private readonly theme = inject(ThemeService);
  private readonly modals = inject(ModalService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly refreshing = signal(false);
  /** Flips once the image fails, so the initial takes over for good. */
  protected readonly avatarFailed = signal(false);

  protected readonly isDark = computed(() => this.theme.mode() === 'dark');

  /** What tapping the language row switches TO, so the row says where it goes. */
  protected readonly otherLangLabel = computed(() =>
    this.lang.lang() === 'ar' ? 'English' : 'العربية',
  );

  protected readonly userName = computed(() => {
    const user = this.auth.user();
    return user ? user.name?.[this.lang.lang()] || user.username : '';
  });

  protected readonly userLogin = computed(() => this.auth.user()?.username ?? '');

  protected readonly initial = computed(() => this.userName().charAt(0).toUpperCase() || '?');

  /**
   * The user's photo URL, or null when there is none.
   *
   * Read off the session defensively rather than from a typed field: the ERP
   * does not return one today, so typing it would describe an API that does not
   * exist. When `GET /auth/profile` grows the field, this is the only line that
   * has to change.
   */
  protected readonly avatarUrl = computed<string | null>(() => {
    if (this.avatarFailed()) return null;
    const user = this.auth.user() as { avatar?: unknown } | null;
    const url = typeof user?.avatar === 'string' ? user.avatar.trim() : '';
    return url || null;
  });

  protected toggleTheme(): void {
    this.theme.set(this.isDark() ? 'light' : 'dark');
  }

  protected toggleLang(): void {
    this.lang.toggle();
  }

  /**
   * Exchange the refresh token for a new pair, on demand.
   *
   * Worth an explicit action because the response is the same shape as login,
   * so the PERMISSION MAP comes back with it: a role edited while somebody was
   * signed in takes effect here without making them sign out and in again.
   *
   * The menu stays open while it runs — menu-item renders the spinner and
   * swallows further clicks, which matters because a rotated refresh token is
   * single-use — and closes once there is something to report.
   *
   * A failure means the token was expired, revoked or already rotated, and the
   * contract is explicit that there is no recovering from it, so the session is
   * dropped and the user returns to the login screen with a reason.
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
            icon: 'circle-check',
            message: this.transloco.translate('auth.sessionRefreshed'),
            type: 'success',
          });
        },
        error: () => {
          this.refreshing.set(false);
          menu.close();
          // `errorInterceptor` keeps `auth/refresh` silent (the sign-in screen
          // reports its own errors), so this is the only place that can say why
          // the user is suddenly back at login.
          this.toaster.show({
            icon: 'circle-error',
            message: this.transloco.translate('auth.sessionExpired'),
            type: 'error',
          });
          this.auth.forceLogout();
        },
      });
  }

  protected changePassword(menu: Popup): void {
    menu.close();
    this.modals.open(ChangePasswordModal, {}, 'center');
  }

  protected signOut(): void {
    this.auth.logout();
  }

  protected signOutEverywhere(): void {
    this.auth.logoutAll();
  }
}
