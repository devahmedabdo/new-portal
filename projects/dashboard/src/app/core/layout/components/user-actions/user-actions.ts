import { Component, computed, inject, input } from '@angular/core';
import { LangService } from '@space-core-translate';
import { Popup, Icon, LangPipe, MenuItem } from '@space-ui/ui';

import { AuthService } from '../../../auth/auth.service';

/**
 * The signed-in user menu.
 *
 * Sign-out revokes the refresh token server-side (`POST /auth/logout`) and
 * then drops the local session; "sign out everywhere" uses `/auth/logout-all`,
 * which revokes every refresh token this user holds.
 */
@Component({
  selector: 'user-actions',
  imports: [Popup, Icon, LangPipe, MenuItem],
  templateUrl: './user-actions.html',
  styleUrl: './user-actions.scss',
})
export class UserActions {
  readonly in_header = input<boolean>(true);

  private readonly auth = inject(AuthService);
  private readonly lang = inject(LangService);

  /** Name of the signed-in user, in the active language. */
  protected readonly userName = computed(() => {
    const user = this.auth.user();
    console.log(user)
    return user ? user?.name?.[this.lang.lang()] || user.username : '';
  });

  /** The lab this session belongs to. */
  protected readonly tenantName = computed(() => {
    const tenant = this.auth.tenantInfo();
    return tenant ? tenant.name[this.lang.lang()] || tenant.code : '';
  });

  protected signOut(): void {
    this.auth.logout();
  }

  protected signOutEverywhere(): void {
    this.auth.logoutAll();
  }
}
