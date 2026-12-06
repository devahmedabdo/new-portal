import { NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { ViewportService } from '@space/core-bootstrap';
import { LangService, LocalizedPipe } from '@space/core-translate';
import { Btn, Icon, MenuItem, Popup, TooltipDirective } from '@space/ui';

import { Brand } from '../../../components/brand/brand';
import { SidebarService } from './sidebar.service';
import { ErrorCountsService } from '../../../../errors/error-counts.service';
import { LeadCountsService } from '../../../../errors/lead-counts.service';
import { SiteCountsService } from '../../../../errors/site-counts.service';
import { LicenceAlertCountsService } from '../../../../errors/licence-alert-counts.service';
import { SuggestionCountsService } from '../../../../errors/suggestion-counts.service';
import { ProspectCountsService } from '../../../../errors/prospect-counts.service';
import { WhatsappCountsService } from '../../../../errors/whatsapp-counts.service';
import { ResolvedSidebarLink } from './sidebar.interface';

/**
 * Collapsed by default, expanded when pinned — the same rail the tenant
 * dashboard uses, minus the workspace switcher (a portal session has no tenant
 * to switch to).
 *
 * A parent with a submenu behaves differently in the two states, which is why
 * the template renders it twice: pinned, it expands inline as a grid-rows
 * transition; collapsed, there is no room for a tree, so the children open in
 * a `<sa-popup>` beside the rail. Same arrangement as the factory app's.
 *
 * No user menu here, even on a phone: the header carries it at every width.
 */
@Component({
  selector: 'app-sidebar',
  imports: [
    NgClass,
    RouterLink,
    RouterLinkActive,
    Icon,
    Btn,
    Popup,
    MenuItem,
    Brand,
    LocalizedPipe,
    TooltipDirective,
  ],
  templateUrl: './sidebar.html',
  styles:`
  ul::-webkit-scrollbar{
    display: none;
  }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Sidebar {
  private readonly sidebar = inject(SidebarService);
  private readonly viewport = inject(ViewportService);
  private readonly lang = inject(LangService);

  private readonly errorCounts = inject(ErrorCountsService);
  private readonly leadCounts = inject(LeadCountsService);
  private readonly prospectCounts = inject(ProspectCountsService);
  private readonly siteCounts = inject(SiteCountsService);
  private readonly licenceAlertCounts = inject(LicenceAlertCountsService);
  private readonly suggestionCounts = inject(SuggestionCountsService);
  private readonly whatsappCounts = inject(WhatsappCountsService);
  protected readonly sections = this.sidebar.sections;

  constructor() {
    // The shell lives as long as the session: the count follows it.
    const destroyRef = inject(DestroyRef);
    this.errorCounts.watch(destroyRef);
    this.leadCounts.watch(destroyRef);
    this.prospectCounts.watch(destroyRef);
    this.siteCounts.watch(destroyRef);
    this.licenceAlertCounts.watch(destroyRef);
    this.suggestionCounts.watch(destroyRef);
    this.whatsappCounts.watch(destroyRef);
  }

  /** The number beside an entry, or 0 for none. */
  protected countOf(item: ResolvedSidebarLink): number {
    if (item.countKey === 'openErrors') return this.errorCounts.open();
    if (item.countKey === 'newLeads') return this.leadCounts.fresh();
    if (item.countKey === 'dueProspects') return this.prospectCounts.due();
    if (item.countKey === 'dueSites') return this.siteCounts.due();
    if (item.countKey === 'licenceAlerts') return this.licenceAlertCounts.count();
    if (item.countKey === 'newSuggestions') return this.suggestionCounts.fresh();
    if (item.countKey === 'unreadWhatsapp') return this.whatsappCounts.unread();
    return 0;
  }
  protected readonly pinned = this.sidebar.pinned;
  protected readonly opened = this.sidebar.opened;
  protected readonly isMobile = this.viewport.isMobile;
  protected readonly rtl = this.lang.isRtl;

  /** Active-link styling, as classes so `routerLinkActive` can toggle them. */
  protected readonly activeClasses: string[] = [
    '!text-success-500',
    '!bg-success-50',
    'dark:!text-[#fff]',
    'dark:!bg-success-500',
  ];
  protected readonly activeClassesStr = this.activeClasses.join(' ');

  protected pin(pinned: boolean): void {
    this.sidebar.pin(pinned);
  }

  /**
   * A leaf navigates and closes any open parent; a parent toggles instead. The
   * `stopImmediatePropagation` on a leaf keeps a click inside an open submenu
   * from re-toggling the parent it sits in.
   */
  protected select(item: ResolvedSidebarLink, event?: Event): void {
    if (!item.submenu?.length) event?.stopImmediatePropagation();
    this.sidebar.toggle(item);
  }
}
