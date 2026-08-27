import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ViewportService } from '@space-core-bootstrap';
import { Btn } from '@space-ui/ui';

import { Notifications } from '../../../components/notifications/notifications';
import { UserActions } from '../../../components/user-actions/user-actions';
import { SidebarService } from '../sidebar/sidebar.service';

/**
 * The top bar: a rounded-bottom card inset from the page edges, the same shape
 * the RETM dashboard uses, rather than a bar flush to the viewport.
 *
 * Dark mode is not here — it lives inside the user menu, where a set-once
 * preference belongs.
 *
 * On mobile the rail is off-screen, so the bar picks up the menu button at the
 * start and the brand mark at the end; the mark is then the only place the user
 * can see which product they are in.
 */
@Component({
  selector: 'app-header',
  imports: [Btn, Notifications, UserActions, TranslocoDirective],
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
