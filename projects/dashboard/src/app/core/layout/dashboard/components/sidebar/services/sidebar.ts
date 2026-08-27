import { computed, inject, Injectable, signal } from '@angular/core';
import { ViewportService } from '@space-core-bootstrap';
import {
  CustomSidebarItem,
  CustomSidebarSection,
  MergedSidebarLink,
  ResolvedSidebarLink,
  SidebarLink,
  SidebarSection,
} from '../interfaces/sidebar.interface';
import { PermissionsService } from 'libs/space-core-permissions/src/lib/permissions.service';
import { DEFAULT_SIDEBAR } from './sidebar.config';
import { SidebarConfigService } from './sidebar-config.service';
import { AuthService } from 'projects/dashboard/src/app/core/auth/auth.service';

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
  private readonly customConfig = inject(SidebarConfigService); // بيرجع CustomSidebarSection[] | null
  sidebar = computed(() => {
    if (!this.customConfig.isLoaded()) {
      return [];
    }

    const custom = this.customConfig.config();
    const merged = custom
      ? this.merge(DEFAULT_SIDEBAR, custom)
      : DEFAULT_SIDEBAR;
    console.log(merged)
    console.log(merged)
    console.log(this.resolveAccess(merged))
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

  private resolveItems(items: MergedSidebarLink[]): ResolvedSidebarLink[] {
    return items
      .map((item) => {
        if (item.hiddenByUser) return null;

        if (item.submenu?.length) {
          const submenu = this.resolveItems(item.submenu);
          if (submenu.length === 0) return null;
          return { ...item, submenu, enabled: true };
        }

        if (!this.hasAccess(item.permission)) return null;
        return { ...item, enabled: true };
      })
      .filter((x): x is ResolvedSidebarLink => x !== null);
  }
  private hasAccess(permission?: string): boolean {
    if (!permission) return true; // مفيش permission = ظاهر لكل حد
    return this.permissions.has(permission);
  }
}
