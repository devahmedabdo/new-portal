import { computed, inject, Injectable, signal } from '@angular/core';
import { ViewportService } from '@space/core-bootstrap';
import { PermissionsService } from '@space/core-permissions';

import { PORTAL_SIDEBAR } from './sidebar.config';
import { ResolvedSidebarLink, ResolvedSidebarSection, SidebarLink } from './sidebar.interface';

const PIN_KEY = 'space-portal-sidebar-pinned';

/**
 * Sidebar state and the permission-resolved navigation.
 *
 * Resolution is recursive so a parent disappears with its last visible child,
 * and a section whose every item is hidden disappears with them — an empty
 * group heading reads like a bug, not like a restriction.
 */
@Injectable({ providedIn: 'root' })
export class SidebarService {
  private readonly viewport = inject(ViewportService);
  private readonly permissions = inject(PermissionsService);

  readonly pinned = signal<boolean>(
    localStorage.getItem(PIN_KEY) === 'true' && !this.viewport.isMobile(),
  );

  /** Which parent is currently expanded — one at a time, by `id`. */
  readonly opened = signal<string>('');

  readonly sections = computed<ResolvedSidebarSection[]>(() =>
    PORTAL_SIDEBAR.map((section) => ({
      ...section,
      items: this.resolveItems(section.items),
    })).filter((section) => section.items.length > 0),
  );

  pin(pinned: boolean): void {
    if (pinned) localStorage.setItem(PIN_KEY, 'true');
    else localStorage.removeItem(PIN_KEY);
    this.pinned.set(pinned);
    if (!pinned) this.opened.set('');
  }

  /** Parents toggle open; leaves navigate and collapse whatever was open. */
  toggle(item: SidebarLink): void {
    if (!item.submenu?.length) {
      this.opened.set('');
      return;
    }
    this.opened.set(this.opened() === item.id ? '' : item.id);
  }

  private resolveItems(items: readonly SidebarLink[]): ResolvedSidebarLink[] {
    return items
      .map((item) => {
        if (item.submenu?.length) {
          const submenu = this.resolveItems(item.submenu);
          return submenu.length ? { ...item, submenu } : null;
        }
        return this.allowed(item) ? { ...item } : null;
      })
      .filter((item): item is ResolvedSidebarLink => item !== null);
  }

  private allowed(item: SidebarLink): boolean {
    return !item.permission || this.permissions.has(item.permission);
  }
}
