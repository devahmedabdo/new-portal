import { Localized } from '@space-core-translate';

import { PermKey } from '../../../../permissions/perm-keys';

/** A count or dot rendered at the end of a nav entry. */
export interface LinkBadge {
  type: 'number' | 'dot';
  value?: string | number;
  /** A `Color` name — defaults to the alert treatment when omitted. */
  color?: string;
}

/** One navigation entry. `permission` is the code that gates its screen. */
export interface SidebarLink {
  /** Stable across renames — this is what the active/open state keys on. */
  id: string;
  name: Localized;
  /** Omitted on a parent that only opens its `submenu`. */
  link?: string;
  icon?: string;
  badge?: LinkBadge;
  /** Missing = visible to every signed-in user. */
  permission?: PermKey;
  submenu?: SidebarLink[];
}

export interface SidebarSection {
  id: string;
  name: Localized;
  items: SidebarLink[];
}

/**
 * What the sidebar actually renders: the tree after permissions have been
 * applied. A parent survives only if at least one of its children did.
 */
export interface ResolvedSidebarLink extends SidebarLink {
  submenu?: ResolvedSidebarLink[];
}

export interface ResolvedSidebarSection extends SidebarSection {
  items: ResolvedSidebarLink[];
}
