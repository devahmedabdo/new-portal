import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ViewportService } from '@space/core-bootstrap';
import { Btn } from '@space/ui';

import { AppLogo } from '../../../components/brand/app-logo';
import { UserMenu } from '../../../components/user-menu/user-menu';
import { SidebarService } from '../sidebar/sidebar.service';

/**
 * The top bar, laid out as the dashboard's: a rounded-bottom card inset from the
 * page edges, carrying the operator's menu and nothing else.
 *
 * Dark mode and language live inside that menu, where a set-once preference
 * belongs, rather than as permanent buttons here.
 *
 * On a phone the rail is off-screen, so the bar picks up the menu button at the
 * start and the platform's mark at the end — the platform's, never a lab's: this
 * console has no tenant context.
 */
@Component({
  selector: 'app-header',
  imports: [Btn, AppLogo, UserMenu, TranslocoDirective],
  templateUrl: './header.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Header {
  private readonly sidebar = inject(SidebarService);
  private readonly viewport = inject(ViewportService);

  protected readonly isMobile = this.viewport.isMobile;

  protected openSidebar(): void {
    this.sidebar.pin(true);
  }
}
