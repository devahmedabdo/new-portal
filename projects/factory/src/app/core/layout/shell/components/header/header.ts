import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ViewportService } from '@space-core-bootstrap';
import { Btn, Icon } from '@space-ui/ui';

import { UserMenu } from '../../../components/user-menu/user-menu';
import { SidebarService } from '../sidebar/sidebar.service';

/**
 * The top bar: a rounded-bottom card inset from the page edges rather than a
 * bar flush to the viewport.
 *
 * Dark mode and language are not here — they live inside the user menu, where a
 * set-once preference belongs.
 *
 * There is no notification bell either. The one in the lab dashboard is not a
 * standalone widget: it reads a `/notifications` endpoint, resolves rows
 * through `lis.*` keys and clicks through to an export or a visit. The ERP has
 * no notifications module, so a bell would open an empty panel backed by a 404.
 *
 * On mobile the rail is off-screen, so the bar picks up the menu button at the
 * start and the brand mark at the end; the mark is then the only place the user
 * can see which product they are in.
 */
@Component({
  selector: 'app-header',
  imports: [Btn, Icon, UserMenu, TranslocoDirective],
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
