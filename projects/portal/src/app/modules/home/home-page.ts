import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space-core-translate';
import { Badge, Btn, Icon, Tone } from '@space-ui/ui';

import { AuthService } from '../../core/auth/auth.service';
import { NotificationsService } from '../../core/layout/components/notifications/notifications.service';
import { SidebarService } from '../../core/layout/shell/components/sidebar/sidebar.service';
import { ResolvedSidebarLink } from '../../core/layout/shell/components/sidebar/sidebar.interface';

/** A destination on the quick-access grid. */
interface Shortcut {
  id: string;
  name: ResolvedSidebarLink['name'];
  link: string;
  icon: string;
}

/** One group of shortcuts, mirroring a sidebar section. */
interface ShortcutGroup {
  id: string;
  name: ResolvedSidebarLink['name'];
  items: Shortcut[];
}

/**
 * The portal's landing screen (`/`).
 *
 * It greets the signed-in user and offers the screens they can actually reach.
 * That list is not written out again here — it is `SidebarService.sections()`,
 * already resolved against the caller's permissions, so a shortcut can never
 * point somewhere the sidebar hides.
 *
 * There is deliberately no statistics block. The legacy home drew one, but its
 * numbers were hardcoded and the `dashboard` request behind them was
 * unreachable — the method returned before making it — so there is no endpoint
 * known to serve them. Inventing figures here would be worse than showing none.
 */
@Component({
  selector: 'app-home-page',
  templateUrl: './home-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, RouterLink, LocalizedPipe, Icon, Tone, Badge, Btn],
})
export class HomePage {
  private readonly auth = inject(AuthService);
  private readonly sidebar = inject(SidebarService);
  protected readonly notifications = inject(NotificationsService);

  protected readonly user = this.auth.user;

  protected readonly avatarUrl = computed(() => this.user()?.profile ?? null);

  /** Initials stand in for a missing avatar rather than a generic silhouette. */
  protected readonly initials = computed(() => {
    const [first = '', second = ''] = (this.user()?.name ?? '').trim().split(/\s+/);
    return (first.charAt(0) + second.charAt(0)).toUpperCase() || '؟';
  });

  /**
   * Everywhere this user can go, grouped as the sidebar groups it.
   *
   * A parent that only opens a submenu contributes its children instead of
   * itself — "Settings" is not a destination, the screens under it are. Home
   * drops out for the obvious reason.
   */
  protected readonly groups = computed<ShortcutGroup[]>(() =>
    this.sidebar
      .sections()
      .map((section) => ({
        id: section.id,
        name: section.name,
        items: section.items.flatMap((item) => toShortcuts(item)),
      }))
      .filter((group) => group.items.length > 0),
  );
}

function toShortcuts(item: ResolvedSidebarLink): Shortcut[] {
  if (item.submenu?.length) return item.submenu.flatMap((child) => toShortcuts(child));
  if (!item.link || item.id === 'home') return [];

  return [{ id: item.id, name: item.name, link: item.link, icon: item.icon ?? 'cube' }];
}
