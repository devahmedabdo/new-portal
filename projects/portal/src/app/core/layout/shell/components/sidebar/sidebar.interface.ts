import { Localized } from '@space/core-translate';

import { PermKey } from '../../../../permissions/perm-keys';

/** One navigation entry. `permission` is the code that gates its screen. */
export interface SidebarLink {
  /** Stable across renames — this is what the active/open state keys on. */
  id: string;
  name: Localized;
  /** Omitted on a parent that only opens its `submenu`. */
  link?: string;
  icon?: string;
  /** Missing = visible to every signed-in operator. */
  permission?: PermKey;
  submenu?: SidebarLink[];
  /**
   * A number shown beside it while above zero — `openErrors`: the errors waiting
   * to be looked at; `newLeads`: demo requests nobody called; `dueProspects`:
   * the follow-ups due today; `unreadWhatsapp`: WhatsApp chats with something unread.
   */
  countKey?: 'openErrors' | 'newLeads' | 'dueProspects' | 'dueSites' | 'licenceAlerts' | 'newSuggestions' | 'unreadWhatsapp';
}

export interface SidebarSection {
  id: string;
  name: Localized;
  items: SidebarLink[];
}

/**
 * What the sidebar actually renders: the tree after permissions have been
 * applied. A parent survives only if at least one of its children did — a
 * group that opens an empty list reads like a bug, not like a restriction.
 */
export interface ResolvedSidebarLink extends SidebarLink {
  submenu?: ResolvedSidebarLink[];
}

export interface ResolvedSidebarSection extends SidebarSection {
  items: ResolvedSidebarLink[];
}
