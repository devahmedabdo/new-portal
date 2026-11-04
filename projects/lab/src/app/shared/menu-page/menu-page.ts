import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Icon } from '@space/ui';
import { map } from 'rxjs';

import { SidebarServices } from '../../core/layout/dashboard/components/sidebar/services/sidebar';
import { MenuDefinition, MenuId, MENUS } from '../../core/navigation/menus';

/**
 * A MENU PAGE — Accounting, Catalogue, Settings: the screens of one menu as
 * cards, under their headings, the way the reports page lists the reports.
 * Which menu comes from the route (`data.menu`), so one component serves
 * them all and a new menu needs only its definition and a route.
 *
 * A card is shown by the sidebar's own rules (role, plan, deployment, the
 * desktop app); a heading with none left is not drawn.
 */
@Component({
  selector: 'app-menu-page',
  templateUrl: './menu-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, RouterLink, Icon, LocalizedPipe],
})
export class MenuPage {
  private readonly route = inject(ActivatedRoute);
  private readonly sidebar = inject(SidebarServices);

  // From the route's data as it changes, not a snapshot: a menu that ever
  // shares a route with another (a parameter) keeps up.
  private readonly menuId = toSignal(this.route.data.pipe(map((data) => data['menu'] as MenuId | undefined)), {
    initialValue: this.route.snapshot.data['menu'] as MenuId | undefined,
  });

  protected readonly menu = computed<MenuDefinition | undefined>(() => {
    const id = this.menuId();
    return id ? MENUS[id] : undefined;
  });

  protected readonly sections = computed(() =>
    (this.menu()?.sections ?? [])
      .map((section) => ({ ...section, links: this.sidebar.visibleLinks(section.links) }))
      .filter((section) => section.links.length > 0),
  );
}
