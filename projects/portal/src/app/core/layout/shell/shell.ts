import { NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ViewportService } from '@space-core-bootstrap';
import { PageHead } from '@space-ui/ui';

import { Header } from './components/header/header';
import { Sidebar } from './components/sidebar/sidebar';
import { SidebarService } from './components/sidebar/sidebar.service';

/** The signed-in shell: rail + header + routed page. */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, Header, Sidebar, PageHead, NgClass],
  templateUrl: './shell.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shell {
  private readonly sidebar = inject(SidebarService);
  private readonly viewport = inject(ViewportService);

  protected readonly pinned = this.sidebar.pinned;
  protected readonly isMobile = this.viewport.isMobile;

  /** On a phone the rail overlays the page, so navigating must close it. */
  protected onActivate(): void {
    if (this.isMobile()) this.sidebar.pin(false);
  }

  protected collapseOnMobile(): void {
    if (this.isMobile()) this.sidebar.pin(false);
  }
}
