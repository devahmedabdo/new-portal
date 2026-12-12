import { computed, inject, Injectable, signal } from '@angular/core';
import { ViewportService } from '@space/core-bootstrap';
import {
  CustomSidebarItem,
  CustomSidebarSection,
  MergedSidebarLink,
  onDeployment,
  ResolvedSidebarLink,
  SidebarLink,
  SidebarSection,
} from '../interfaces/sidebar.interface';
import { PermissionsService } from '@space/core-permissions';
import { DEFAULT_SIDEBAR } from './sidebar.config';
import { SidebarConfigService } from './sidebar-config.service';
import { AuthService } from 'projects/lab/src/app/core/auth/auth.service';
import { FeaturesService } from 'projects/lab/src/app/core/system/features.service';
import { DesktopService } from 'projects/lab/src/app/core/desktop/desktop';

@Injectable({
  providedIn: 'root',
})
export class SidebarServices {
  viewport_s = inject(ViewportService);
  pinned = signal<boolean>(
    localStorage.getItem('pinned') == 'true' && !this.viewport_s.isMobile(),
  );
  private readonly permissions = inject(PermissionsService);
  private readonly auth = inject(AuthService);
  /** The plan's features. `has()` reads a signal, so the menu redraws when `/init` answers. */
  private readonly features = inject(FeaturesService);
  /** Whether this page is the desktop app's lab window. */
  private readonly desktop = inject(DesktopService);
  private readonly customConfig = inject(SidebarConfigService); // بيرجع CustomSidebarSection[] | null
  sidebar = computed(() => {
    if (!this.customConfig.isLoaded()) {
      return [];
    }

    const custom = this.customConfig.config();
    const merged = custom
      ? this.merge(DEFAULT_SIDEBAR, custom)
      : DEFAULT_SIDEBAR;
    return this.resolveAccess(merged);
  });

  // دمج ترتيب/إخفاء المستخدم مع الـ default، وأي عنصر جديد مش موجود عند المستخدم بيتضاف تلقائي
  private merge(
    defaultSections: SidebarSection[],
    customSections: CustomSidebarSection[],
  ): SidebarSection[] {
    return defaultSections.map((section) => {
      const custom = customSections.find((s) => s.id === section.id);
      if (!custom?.items) return section;
      return {
        ...section,
        items: this.mergeItems(section.items, custom.items),
      };
    });
  }
  // submenu items under a fully custom parent have no default counterpart at all
  private mergeCustomOnly(items: CustomSidebarItem[]): MergedSidebarLink[] {
    return items.map((c) => ({
      id: c.id,
      name: c.name,
      icon: c.icon,
      link: c.link,
      permission: c.permission,
      submenu: c.submenu ? this.mergeCustomOnly(c.submenu) : undefined,
      hiddenByUser: c.hidden,
    }));
  }
  private mergeItems(defaultItems: SidebarLink[], customItems: CustomSidebarItem[]): MergedSidebarLink[] {
    const customIds = customItems.filter((c) => !c.isCustom).map((c) => c.id);
    const ordered: MergedSidebarLink[] = [];

    for (const c of customItems) {
      if (c.isCustom) {
        // fully user-created item — no default counterpart
        ordered.push({
          id: c.id,
          name: c.name,
          icon: c.icon,
          link: c.link,
          permission: c.permission,
          submenu: c.submenu ? this.mergeCustomOnly(c.submenu) : undefined,
          hiddenByUser: c.hidden,
        });
        continue;
      }

      const base = defaultItems.find((d) => d.id === c.id);
      if (!base) continue; // default item removed from the app, skip

      const submenu = base.submenu
        ? this.mergeItems(base.submenu, c.submenu ?? [])
        : undefined;

      ordered.push({
        ...base,
        name: c.nameOverride ?? base.name,
        icon: c.iconOverride ?? base.icon,
        link: c.linkOverride ?? base.link,
        submenu,
        hiddenByUser: c.hidden,
      });
    }

    const newDefaultItems = defaultItems.filter((d) => !customIds.includes(d.id));
    return [...ordered, ...newDefaultItems];
  }

  private resolveAccess(sections: SidebarSection[]): SidebarSection[] {
    return sections
      .map((s) => ({ ...s, items: this.resolveItems(s.items) }))
      .filter((s) => s.items.length > 0) as any;
  }

  /**
   * The links a user may open, by the sidebar's own rules — role, plan,
   * deployment, desktop. A menu page shows its cards through this, so it never
   * offers a screen the sidebar would hide.
   */
  visibleLinks<T extends SidebarLink>(links: readonly T[]): (T & ResolvedSidebarLink)[] {
    return this.resolveItems([...links]) as (T & ResolvedSidebarLink)[];
  }

  private resolveItems(items: MergedSidebarLink[]): ResolvedSidebarLink[] {
    return items
      .map((item) => {
        if (item.hiddenByUser) return null;
        // Before the submenu: a feature on a parent hides everything under it.
        if (!this.hasFeature(item.feature)) return null;
        if (item.deployment && !onDeployment(item.deployment, this.features.init()?.deployment)) return null;
        if (item.desktop && !this.desktop.present) return null;

        if (item.submenu?.length) {
          const submenu = this.resolveItems(item.submenu);
          if (submenu.length === 0) return null;
          return { ...item, submenu, enabled: true };
        }

        // A menu page's entry: there while any screen on the page is.
        if (item.hub) {
          const hub = this.resolveItems([...item.hub]);
          if (hub.length === 0 || !this.hasAccess(item.permission)) return null;
          return { ...item, hub, enabled: true };
        }

        if (!this.hasAccess(item.permission)) return null;
        return { ...item, enabled: true };
      })
      .filter((x): x is ResolvedSidebarLink => x !== null);
  }
  private hasAccess(permission?: string | readonly string[]): boolean {
    if (!permission) return true; // مفيش permission = ظاهر لكل حد
    // A list needs every one of them.
    if (typeof permission !== 'string') return permission.every((key) => this.permissions.has(key));
    return this.permissions.has(permission);
  }

  /** No feature = every plan. Unknown plan (before `/init`, or on its failure) = shown. */
  private hasFeature(feature?: string): boolean {
    return !feature || this.features.has(feature);
  }
}
