import { NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ViewportService } from '@space/core-bootstrap';
import { PageHead } from '@space/ui';

import { PwaStatus } from '../../pwa/pwa-status';
import { Header } from './components/header/header';
import { Sidebar } from './components/sidebar/sidebar';
import { SidebarService } from './components/sidebar/sidebar.service';

/** Rail + header + the routed screen. */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, Header, Sidebar, PageHead, PwaStatus, NgClass],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex w-full bg-panel-secondary">
      <app-sidebar class="z-50 block"></app-sidebar>

      <div class="min-w-0 grow" [ngClass]="{ 'h-svh overflow-hidden': isMobile() && pinned() }">
        <app-pwa-status></app-pwa-status>
        <app-header></app-header>

        <!-- 74px = the header card plus its inset. Content scrolls, chrome does not. -->
        <div class="h-[calc(100dvh-74px)] overflow-auto" (click)="collapseOnMobile()">
          <div class="mx-auto p-4 md:px-8" style="max-width: var(--max-container, 1225px)">
            <!-- One head for every screen; each route declares its own route data. -->
            <app-page-head></app-page-head>
            <router-outlet (activate)="onActivate()" />
          </div>
        </div>
      </div>
    </div>
  `,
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
