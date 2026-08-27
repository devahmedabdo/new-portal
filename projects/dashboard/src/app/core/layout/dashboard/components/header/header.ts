import { Lang } from './../../../components/lang/lang';
import { Component, inject } from '@angular/core';
import { SidebarServices } from '../sidebar/services/sidebar';
import { Theme } from '../../../components/theme/theme';
import { Notifications } from '../../../components/notifications/notifications';
import { UserActions } from '../../../components/user-actions/user-actions';
import { Merchant } from '../../../components/merchant/merchant';
import { Icon, Btn, } from '@space-ui/ui';
import { ViewportService } from '@space-core-bootstrap';
import { AuthService } from '../../../../auth/auth.service';
import { RouterLink } from "@angular/router";

@Component({
  selector: 'app-header',
  imports: [Icon, Theme, Btn, Lang, Notifications, UserActions, Merchant, RouterLink],
  templateUrl: './header.html',
  styleUrl: './header.scss',
})
export class Header {
  sidebar_s = inject(SidebarServices);
  viewport_s = inject(ViewportService);
  pinned = this.sidebar_s.pinned;
  isMobile = this.viewport_s.isMobile;
  toggleSidebar(pin: boolean) {
    this.sidebar_s.pinned.set(pin);
  }
  private readonly auth = inject(AuthService);

  toggleVariants() {
    // this.auth.permissions()['products.variants.view']
    //   ? this.auth.revoke('products.variants.view')
    //   : this.auth.grant('products.variants.view');
  }
}
