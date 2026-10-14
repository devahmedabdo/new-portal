import { NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { ViewportService } from '@space/core-bootstrap';
import { LangService, LocalizedPipe } from '@space/core-translate';
import { Btn, Icon, TooltipDirective } from '@space/ui';

import { Brand } from '../../../components/brand/brand';
import { SidebarService } from './sidebar.service';

/**
 * A collapsed rail that expands when pinned, and a drawer on a phone.
 *
 * Nothing nests: every entry is a screen, so there are no submenus to open and
 * a tap always navigates. That is worth stating because the shared portal rail
 * this is modelled on carries the machinery for both.
 */
@Component({
  selector: 'app-sidebar',
  imports: [NgClass, RouterLink, RouterLinkActive, Icon, Btn, Brand, LocalizedPipe, TooltipDirective],
  templateUrl: './sidebar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Sidebar {
  private readonly sidebar = inject(SidebarService);
  private readonly viewport = inject(ViewportService);
  private readonly lang = inject(LangService);

  protected readonly sections = this.sidebar.sections;
  protected readonly pinned = this.sidebar.pinned;
  protected readonly isMobile = this.viewport.isMobile;
  protected readonly rtl = this.lang.isRtl;

  /** Active-link styling, as classes so `routerLinkActive` can toggle them. */
  protected readonly activeClasses: string[] = [
    '!text-success-600',
    '!bg-success-50',
    'dark:!text-white',
    'dark:!bg-success-600',
  ];

  protected pin(pinned: boolean): void {
    this.sidebar.pin(pinned);
  }
}
