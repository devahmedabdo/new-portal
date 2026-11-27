import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ThemeService } from '@space/core-bootstrap';
import { LangService } from '@space/core-translate';
import { ModalService } from '@space/ui-modal';
import { Icon, MenuItem, Popup, Selection, ToastService } from '@space/ui';

import { AuthService } from '../../../auth/auth.service';
import { ChangePasswordModal } from '../../../../modules/auth/change-password-modal';
import { MyProfileModal } from '../../../../modules/auth/my-profile-modal';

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
 * The avatar is the user's own photo when they have one, and their initial when
 * they do not — which stays the common case on a factory floor, where most
 * logins are shared terminals nobody has photographed.
 *
 * The photo is fetched as a BLOB, never bound as a url: `GET /auth/profile-image`
 * is authenticated, so an `img src` pointing at it would arrive with no bearer
 * token, and the server serves every uploaded file as an attachment rather than
 * inline so that nothing can execute whatever the bytes turn out to be. It is
 * the `/auth` route and not `/users/:id/profile-image` because that one needs
 * `erp_users:view`, and a storekeeper who may not browse the user directory
 * must still see themselves up here.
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
        @if(isSystem()){
          <menu-item icon="user" (clicked)="editProfile(menu)">
            {{ t('auth.myProfile') }}
          </menu-item>

        }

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

  /** "Dark" covers `system` resolving to dark, so the switch agrees with what is on screen. */
  protected readonly isDark = computed(
    () =>
      this.theme.mode() === 'dark' ||
      (this.theme.mode() === 'system' && globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches === true),
  );

  /** What tapping the language row switches TO, so the row says where it goes. */
  protected readonly otherLangLabel = computed(() =>
    this.lang.lang() === 'ar' ? 'English' : 'العربية',
  );

  protected readonly userName = computed(() => {
    const user = this.auth.user();
    return user ? user.name?.[this.lang.lang()] || user.username : '';
  });

  protected readonly userLogin = computed(() => this.auth.user()?.username ?? '');
  protected readonly isSystem = computed(() => this.auth.user()?.isSystem ?? false);

  protected readonly initial = computed(() => this.userName().charAt(0).toUpperCase() || '?');

  /** The object url of the fetched photo, once its bytes are in hand. */
  private readonly avatarObjectUrl = signal<string | null>(null);

  /** What the `img` binds to, or null to fall back to the initial. */
  protected readonly avatarUrl = computed<string | null>(() =>
    this.avatarFailed() ? null : this.avatarObjectUrl(),
  );

  /** The photo already fetched, so a session refresh does not re-fetch it. */
  private loadedPhotoKey: string | null = null;

  constructor() {
    /*
     * Keyed on the stored file key rather than on "have we loaded once": a
     * session refresh replaces the user object with an identical one, and
     * without the key this would re-download the same picture every time. When
     * the key CHANGES — somebody set a new photo and the user signed in again —
     * that is exactly when it should re-download.
     */
    effect(() => {
      const key = this.auth.user()?.profileImage?.fileKey ?? null;
      if (key === this.loadedPhotoKey) return;
      this.loadedPhotoKey = key;
      this.releaseAvatar();
      if (key) this.loadAvatar();
    });

    // Object urls are a document-lifetime resource.
    this.destroyRef.onDestroy(() => this.releaseAvatar());
  }

  /**
   * Fetches the photo as a blob and holds an object url for it.
   *
   * A failure is swallowed: the initial is a perfectly good avatar, and an
   * error toast for a picture that would not load would be noise on every page
   * of the app.
   */
  private loadAvatar(): void {
    this.auth
      .ownProfileImage()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (!response.body) return;
          this.avatarFailed.set(false);
          this.avatarObjectUrl.set(URL.createObjectURL(response.body));
        },
        error: () => this.avatarFailed.set(true),
      });
  }

  private releaseAvatar(): void {
    const url = this.avatarObjectUrl();
    if (url) URL.revokeObjectURL(url);
    this.avatarObjectUrl.set(null);
  }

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

  /**
   * Your own name, phone and photo.
   *
   * Beside "change password" and for the same reason: how you are presented is
   * not a privilege a role grants. It is also the ONLY route that reaches the
   * seeded super-admin, whose record the users screen refuses to write to at
   * all — see `MyProfileModal`.
   */
  protected editProfile(menu: Popup): void {
    menu.close();
    this.modals.open(MyProfileModal, {}, 'center');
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
