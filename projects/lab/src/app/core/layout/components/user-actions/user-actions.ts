import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ThemeService } from '@space/core-bootstrap';
import { LangService } from '@space/core-translate';
import { ModalService } from '@space/ui-modal';
import { Icon, MenuItem, Popup, Selection, ToastService } from '@space/ui';

import { AuthService } from '../../../auth/auth.service';
import { refreshEndsSession } from '../../../http/auth-token.interceptor';

/**
 * The signed-in user's menu — identity, appearance, session, sign out — in the
 * factory app's layout.
 *
 * Identity comes first, and its second line is the LAB: in a multi-tenant app
 * the session's lab must never be ambiguous. The avatar is the user's initial —
 * the tenant API serves no profile photo, and a stock picture of somebody else
 * is worse than a letter.
 *
 * Dark mode and language are rows here rather than header buttons: a
 * preference set once does not deserve permanent chrome.
 *
 * Sign-out revokes the refresh token server-side (`POST /auth/logout`) and then
 * drops the local session; "sign out everywhere" uses `/auth/logout-all`, which
 * revokes every refresh token this user holds.
 */
@Component({
  selector: 'user-actions',
  imports: [Popup, Icon, MenuItem, Selection, TranslocoDirective],
  templateUrl: './user-actions.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserActions {
  private readonly auth = inject(AuthService);
  private readonly lang = inject(LangService);
  private readonly theme = inject(ThemeService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly modals = inject(ModalService);

  protected readonly refreshing = signal(false);

  /**
   * "Dark" covers `system` resolving to dark, so the switch agrees with what is on screen
   * rather than with the stored preference. It read the mode alone: a first open on a PC in
   * dark mode showed a dark page and the switch off, and the first tap changed nothing.
   */
  protected readonly isDark = computed(
    () =>
      this.theme.mode() === 'dark' ||
      (this.theme.mode() === 'system' && globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches === true),
  );

  /** What tapping the language row switches TO, so the row says where it goes. */
  protected readonly otherLangLabel = computed(() => (this.lang.lang() === 'ar' ? 'English' : 'العربية'));

  /** Name of the signed-in user, in the active language. */
  protected readonly userName = computed(() => {
    const user = this.auth.user();
    return user ? user.name?.[this.lang.lang()] || user.username : '';
  });

  /** The lab this session belongs to. */
  protected readonly tenantName = computed(() => {
    const tenant = this.auth.tenantInfo();
    return tenant ? tenant.name?.[this.lang.lang()] || tenant.code : '';
  });

  protected readonly initial = computed(() => this.userName().charAt(0).toUpperCase() || '?');

  protected toggleTheme(): void {
    this.theme.set(this.isDark() ? 'light' : 'dark');
  }

  /**
   * Reloads after switching: server responses (error messages, lookup labels)
   * are localized from the x-lang header, so data already on screen would
   * otherwise stay in the previous language.
   */
  protected toggleLang(): void {
    this.lang.toggle();
    location.reload();
  }

  /**
   * Exchange the refresh token for a new pair, on demand. The response carries
   * the permission map, so a role edited while somebody was signed in takes
   * effect without signing out and in again.
   *
   * A refusal means the token was expired, revoked or already rotated — there
   * is no recovering from that, so the session is dropped with a reason. A
   * server that did not answer ends nothing: the session stays, and the
   * failed request has already said why (`errorInterceptor` toasts it).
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
        error: (error: unknown) => {
          this.refreshing.set(false);
          menu.close();
          if (!refreshEndsSession(error)) return;
          this.toaster.show({
            icon: 'circle-error',
            message: this.transloco.translate('auth.sessionExpired'),
            type: 'error',
          });
          this.auth.forceLogout();
        },
      });
  }

  /** Every release note the platform has published. */
  protected whatsNew(menu: Popup): void {
    menu.close();
    void this.router.navigate(['/updates']);
  }

  /** The laboratory's suggestions to the platform, and where each stands. */
  protected suggestions(menu: Popup): void {
    menu.close();
    void this.router.navigate(['/suggestions']);
  }

  /**
   * Your own name, and your own password — beside the session rows because
   * neither is a privilege a role grants: `/auth/profile` and
   * `/auth/change-password` act on the signed-in account only.
   *
   * Loaded when opened: the header is in the initial bundle, and the form
   * machinery behind these windows would push it past its budget.
   */
  protected async editProfile(menu: Popup): Promise<void> {
    menu.close();
    const { MyProfileModal } = await import('../../../../modules/auth/my-profile-modal');
    this.modals.open(MyProfileModal, {}, 'center');
  }

  protected async changePassword(menu: Popup): Promise<void> {
    menu.close();
    const { ChangePasswordModal } = await import('../../../../modules/auth/change-password-modal');
    this.modals.open(ChangePasswordModal, {}, 'center');
  }

  protected signOut(): void {
    this.auth.logout();
  }

  protected signOutEverywhere(): void {
    this.auth.logoutAll();
  }
}
