import { Localized } from "@space-core-translate";
import { PermKey } from "projects/dashboard/src/app/core/permissions/perm-keys";

export interface LinkBadge {
  // id: string; // ثابت ومش بيتغير أبداً
  type: string;
  value: string;
  color: string;
}
export interface SidebarLink {
  id: string; // ثابت ومش بيتغير أبداً
  name: Localized;
  link?: string;
  icon?: string;
  badge?: LinkBadge;
  permission?: PermKey; // permission key بدل access: true
  submenu?: SidebarLink[];
}

export interface SidebarSection {
  id: string;
  name: Localized;
  items: SidebarLink[];
}

export interface ResolvedSidebarLink extends SidebarLink {
  enabled: boolean;
  submenu?: ResolvedSidebarLink[];
}

// شكل التخصيص المحفوظ (سواء local storage أو backend)
// export interface CustomSidebarItem {
//   id: string;
//   hidden?: boolean;
//   submenu?: CustomSidebarItem[];
// }
// export interface CustomSidebarSection {
//   id: string;
//   items?: CustomSidebarItem[];
// }
export interface MergedSidebarLink extends SidebarLink {
  hiddenByUser?: boolean;
  submenu?: MergedSidebarLink[];
}
export interface CustomSidebarItem {
  id: string;               // existing default id, OR a generated id for custom items
  hidden?: boolean;
  isCustom?: boolean;       // true = fully user-created, not tied to DEFAULT_SIDEBAR
  nameOverride: Localized;    // renames a default item
  iconOverride?: string;    // changes icon of a default item
  linkOverride?: string;

  // only used when isCustom = true
  name: Localized;
  icon?: string;
  link?: string;
  permission?: PermKey;      // custom items can optionally require a permission too

  submenu?: CustomSidebarItem[];
}

export interface CustomSidebarSection {
  id: string;
  items?: CustomSidebarItem[];
}