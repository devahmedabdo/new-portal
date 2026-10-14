import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ViewportService } from '@space/core-bootstrap';
import { Btn } from '@space/ui';

import { AppLogo } from '../../../components/brand/app-logo';
import { NotificationBell } from '../../../components/notification-bell/notification-bell';
import { UserMenu } from '../../../components/user-menu/user-menu';
import { SidebarService } from '../sidebar/sidebar.service';

/**
 * The top bar: a rounded-bottom card inset from the page edges rather than a
 * bar flush to the viewport.
 *
 * Dark mode and language are not here — they live inside the user menu, where a
 * set-once preference belongs.
 *
 * The bell is here now that the ERP has an inbox of its own (`/notifications`).
 * It polls its count rather than listening on a socket, because this app runs no
 * socket gateway — see the component for why that is the honest increment.
 *
 * On mobile the rail is off-screen, so the bar picks up the menu button at the
 * start and the brand mark at the end; the mark is then the only place the user
 * can see which product they are in.
 */
@Component({
  selector: 'app-header',
  imports: [Btn, AppLogo, UserMenu, NotificationBell, TranslocoDirective],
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
