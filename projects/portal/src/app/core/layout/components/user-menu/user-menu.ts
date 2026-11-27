import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ThemeService } from '@space/core-bootstrap';
import { LangService } from '@space/core-translate';
import { ModalService } from '@space/ui-modal';
import { Icon, MenuItem, Popup, Selection, ToastService } from '@space/ui';

import { AuthService } from '../../../auth/auth.service';
import { ChangePasswordModal } from '../../../../modules/auth/change-password-modal';

/**
 * The signed-in operator's menu — identity, appearance, password, session, sign
 * out — in the dashboard's layout.
 *
 * Identity comes first, and its second line is the operator's login: an operator
 * console has no lab to name, and must never leave "who am I" ambiguous.
 *
 * Dark mode and language are rows here rather than header buttons: a preference
 * set once does not deserve permanent chrome. Switching language reloads the
 * page (`LangService.set`), because server responses are localized from `x-lang`.
 *
 * The menu stays open while a row is used, so the dark-mode switch is seen to
 * flip; a row that leads somewhere else closes it first.
 *
 * Sign-out revokes the refresh token server-side (`POST /auth/logout`) before
 * dropping the local session; "sign out everywhere" uses `/auth/logout-all`,
 * which revokes every refresh token this operator holds.
 */
@Component({
  selector: 'app-user-menu',
  imports: [Popup, Icon, MenuItem, Selection, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sa-popup *transloco="let t" #menu [auto_close]="false" header_class="block" [width]="256">
      <!-- "popup-trigger" is the one slot sa-popup projects; a trigger marked any other way never renders. -->
      <button popup-trigger type="button" class="group flex cursor-pointer items-center gap-1 text-ink-secondary"
        [attr.aria-label]="userName()">
        <span data-avatar
          class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-50 text-sm font-medium text-primary-700 dark:bg-primary-950 dark:text-primary-300">
          {{ initial() }}
        </span>
        <sa-icon icon="down" class="group-hover:text-success-500" [size]="18"></sa-icon>
      </button>

      <!-- Identity first: an operator console must never leave "who am I" ambiguous. -->
      <div class="border-b border-edge px-3 py-2">
        <span class="block truncate font-medium">{{ userName() }}</span>
        <span class="block truncate text-xs text-ink-secondary">{{ userLogin() }}</span>
      </div>

      <!--
        The row toggles as a whole, so the switch is display-only — letting it
        handle its own click too would fire the toggle twice.
      -->
      <menu-item icon="moon" (clicked)="toggleTheme()">
        {{ t('app.darkMode') }}
        <sa-selection end-selection size="s" class="pointer-events-none" [tabindex]="-1"
          [checked]="isDark()"></sa-selection>
      </menu-item>

      <menu-item icon="lang" [divider]="true" (clicked)="toggleLang()">
        {{ t('app.language') }}
        <span end-badge class="text-xs text-ink-secondary">{{ otherLangLabel() }}</span>
      </menu-item>

      <menu-item icon="lock-password" (clicked)="changePassword(menu)">
        {{ t('auth.changePassword') }}
      </menu-item>
      <menu-item icon="reload" [loading]="refreshing()" (clicked)="refreshSession(menu)">
        {{ t('auth.refreshSession') }}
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

  /** "Dark" covers `system` resolving to dark, so the switch agrees with what is on screen. */
  protected readonly isDark = computed(
    () =>
      this.theme.mode() === 'dark' ||
      (this.theme.mode() === 'system' && globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches === true),
  );

  /** What tapping the language row switches TO, so the row says where it goes. */
  protected readonly otherLangLabel = computed(() => (this.lang.lang() === 'ar' ? 'English' : 'العربية'));

  protected readonly userName = computed(() => {
    const user = this.auth.user();
    return user ? user.name?.[this.lang.lang()] || user.username : '';
  });

  protected readonly userLogin = computed(() => this.auth.user()?.username ?? '');

  protected readonly initial = computed(() => this.userName().charAt(0).toUpperCase() || '?');

  protected toggleTheme(): void {
    this.theme.set(this.isDark() ? 'light' : 'dark');
  }

  /** Reloads the page: see `LangService.set`. */
  protected toggleLang(): void {
    this.lang.toggle();
  }

  /** The menu closes first, so the dialog does not open over a menu still showing. */
  protected changePassword(menu: Popup): void {
    menu.close();
    this.modals.open(ChangePasswordModal, {}, 'center');
  }

  /**
   * Exchange the refresh token for a new pair, on demand. The response carries
   * the permission map, so a role edited while the operator was signed in takes
   * effect without signing out and in again.
   *
   * A failure means the token was expired, revoked or already rotated — there
   * is no recovering from that, so the session is dropped with a reason.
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
          this.toaster.show({
            icon: 'circle-error',
            message: this.transloco.translate('auth.sessionExpired'),
            type: 'error',
          });
          this.auth.forceLogout();
        },
      });
  }

  protected signOut(): void {
    this.auth.logout();
  }

  protected signOutEverywhere(): void {
    this.auth.logoutAll();
  }
}
