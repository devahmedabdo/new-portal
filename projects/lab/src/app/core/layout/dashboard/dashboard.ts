import { Component, inject, signal } from '@angular/core';
import { VersionBanner } from '../components/version-banner/version-banner';
import { BranchServerBanner } from '../../copy/branch-server-banner';
import { CopyBanner } from '../../copy/copy-banner';
import { RouterOutlet } from '@angular/router';
import { Header } from './components/header/header';
import { Sidebar } from './components/sidebar/sidebar';
import { SidebarServices } from './components/sidebar/services/sidebar';
import { NgClass } from '@angular/common';
import { ViewportService } from '@space/core-bootstrap';
import { Loading, PageHead } from '@space/ui';
import { WhatsNewService } from '../../release-notes/whats-new.service';
import { injectNavigationInProgress } from './navigation-progress';

@Component({
  selector: 'app-dashboard',
  imports: [RouterOutlet, Header, Sidebar, NgClass, PageHead, VersionBanner, CopyBanner, BranchServerBanner, Loading],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss'
})
export class Dashboard {
  constructor() {
    // The platform's release notes this user has not been shown: once, on the first signed-in screen.
    inject(WhatsNewService).check();
  }
  /**
   * A screen on its way — mostly its code downloading. Shown as a bar over the
   * page being left, or, on the first entry, as a spinner where the page will be:
   * the dashboard used to open on an empty space until its charts had loaded.
   */
  protected readonly navigating = injectNavigationInProgress();
  /** Whether a screen has been drawn yet — before one, the spinner takes its place. */
  protected readonly hasPage = signal(false);

  sidebar_s = inject(SidebarServices)
  viewport_s = inject(ViewportService)
  pinned = this.sidebar_s.pinned
  isMobile = this.viewport_s.isMobile
  activate() {
    this.hasPage.set(true)
    console.log('activate')
    if (this.isMobile()) {
      console.log('mobile')
      this.sidebar_s.pinned.set(false)
    }
  }
  close(e: Event) {
    e.stopPropagation()
    this.sidebar_s.pinned.set(false)
  }
}
