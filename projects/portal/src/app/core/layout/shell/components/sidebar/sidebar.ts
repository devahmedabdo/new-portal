import { NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { ViewportService } from '@space/core-bootstrap';
import { LangService, LocalizedPipe } from '@space/core-translate';
import { Btn, Icon, MenuItem, Popup, TooltipDirective } from '@space/ui';

import { Brand } from '../../../components/brand/brand';
import { SidebarService } from './sidebar.service';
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
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Sidebar {
  private readonly sidebar = inject(SidebarService);
  private readonly viewport = inject(ViewportService);
  private readonly lang = inject(LangService);

  protected readonly sections = this.sidebar.sections;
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
