import { Localized } from "@space/core-translate";
import { PermKey } from "projects/lab/src/app/core/permissions/perm-keys";
import type { Deployment } from "projects/lab/src/app/core/system/features.service";

/** Whether an entry shown on `wanted` (one deployment, or any of a list) is shown on `at` — hidden until `/init` says. */
export function onDeployment(wanted: Deployment | readonly Deployment[], at: Deployment | undefined): boolean {
  if (!at) return false;
  return typeof wanted === 'string' ? wanted === at : wanted.includes(at);
}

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
  /** The permission the screen needs; a list when it needs ALL of them (a report: `analytics:view` and what it reads). */
  permission?: PermKey | readonly PermKey[];
  /**
   * A plan feature code (`FEATURE.*`, from `/init`). Absent from the lab's plan
   * → the entry and its whole submenu are hidden. Checked IN ADDITION to
   * `permission`, never instead of it. Optimistic until `/init` answers.
   */
  feature?: string;
  /**
   * Shown on this deployment only (`/init`'s `deployment`): the licence page
   * exists on an offline laboratory's server, never in the cloud; patients'
   * results online in the cloud, never on a laboratory's own server. Hidden
   * until `/init` says which.
   */
  deployment?: Deployment | readonly Deployment[];
  /**
   * Shown in the desktop app only — where its bridge to this PC exists (D21):
   * the This PC screens. Never in a browser.
   */
  desktop?: true;
  submenu?: SidebarLink[];
  /**
   * The screens of the MENU PAGE this entry opens (`core/navigation/menus.ts`):
   * drawn as one link, shown while the user may open any of them, and lit on
   * every one of them as well as on the page itself.
   */
  hub?: readonly SidebarLink[];
}

export interface SidebarSection {
  id: string;
  name: Localized;
  items: SidebarLink[];
}

export interface ResolvedSidebarLink extends SidebarLink {
  enabled: boolean;
  submenu?: ResolvedSidebarLink[];
  hub?: ResolvedSidebarLink[];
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