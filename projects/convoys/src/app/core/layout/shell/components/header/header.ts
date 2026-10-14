import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ViewportService } from '@space/core-bootstrap';
import { Btn } from '@space/ui';

import { ConnectionChip } from '../../../../pwa/connection-chip';
import { AppMenu } from '../../../components/app-menu/app-menu';
import { ConvoySwitcher } from '../../../components/convoy-switcher/convoy-switcher';
import { LogoMark } from '../../../components/brand/logo-mark';
import { SidebarService } from '../sidebar/sidebar.service';

/**
 * The top bar: which convoy, and how to start the next patient.
 *
 * "Register" is duplicated here as well as in the rail on purpose. It is the
 * action the app exists for, it is taken thirty times an hour on a convoy day,
 * and on a phone the rail is a drawer that has to be opened first.
 */
@Component({
  selector: 'app-header',
  imports: [TranslocoDirective, Btn, ConvoySwitcher, AppMenu, LogoMark, RouterLink, ConnectionChip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div *transloco="let t" class="md:px-3">
      <header
        class="flex items-center gap-2 rounded-b-xl border border-t-0 border-edge bg-panel p-3"
      >
        @if (isMobile()) {
          <sa-btn icon="menu" class="shrink-0" variant="" (clicked)="openSidebar()"></sa-btn>
        }

        <app-convoy-switcher class="min-w-0"></app-convoy-switcher>

        <div class="ms-auto flex shrink-0 items-center gap-2">
          <!-- Whether the network is there, and whether that matters yet. -->
          <app-connection-chip></app-connection-chip>

          <sa-btn
            variant="primary"
            color="success"
            icon="user-add"
            routerLink="/register"
            [classes]="isMobile() ? 'icon' : ''"
          >
            @if (!isMobile()) {
              {{ t('cv.register.title') }}
            }
          </sa-btn>

          <app-menu></app-menu>

          @if (isMobile()) {
            <app-logo-mark class="text-brand" [size]="28"></app-logo-mark>
          }
        </div>
      </header>
    </div>
  `,
})
export class Header {
  private readonly sidebar = inject(SidebarService);
  private readonly viewport = inject(ViewportService);

  protected readonly isMobile = this.viewport.isMobile;

  protected openSidebar(): void {
    this.sidebar.pin(true);
  }
}
