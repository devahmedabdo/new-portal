import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ViewportService } from '@space/core-bootstrap';
import { Btn } from '@space/ui';

import { AuthService } from '../../../../auth/auth.service';
import { BranchChip } from '../../../components/branch-chip/branch-chip';
import { Logo } from '../../../components/logo/logo';
import { Notifications } from '../../../components/notifications/notifications';
import { QuickActions } from '../../../components/quick-actions/quick-actions';
import { UserActions } from '../../../components/user-actions/user-actions';
import { SidebarServices } from '../sidebar/services/sidebar';

/**
 * The top bar, laid out like the factory app's: a rounded-bottom card inset
 * from the page edges, carrying the quick actions (a new visit, patient or
 * expense — `QuickActions`, a menu on narrow screens), the bell and the user
 * menu.
 *
 * Dark mode and language live inside the user menu, where a set-once
 * preference belongs, rather than as permanent buttons here.
 *
 * On mobile the sidebar is off-screen, so the bar picks up the menu button at
 * the start and the lab's mark at the end — its own logo when the lab profile
 * has one — which is then the only place that says which lab the session is in.
 */
@Component({
  selector: 'app-header',
  imports: [Btn, Logo, QuickActions, BranchChip, Notifications, UserActions, TranslocoDirective],
  templateUrl: './header.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Header {
  private readonly sidebar = inject(SidebarServices);
  private readonly viewport = inject(ViewportService);
  private readonly auth = inject(AuthService);

  protected readonly isMobile = this.viewport.isMobile;
  protected readonly labLogo = computed(() => this.auth.tenantInfo()?.logo || null);

  protected openSidebar(): void {
    this.sidebar.pinned.set(true);
  }
}
