import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { IsActiveMatchOptions, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Icon } from '@space/ui';

import { AppLogo } from '../../shared/app-logo';
import { ConnectionChip } from '../pwa/connection-chip';
import { PwaService } from '../pwa/pwa.service';
import { PwaStatus } from '../pwa/pwa-status';
import { AppMenu } from './app-menu';

interface NavItem {
  link: string;
  icon: string;
  labelKey: string;
  exact: boolean;
}

/**
 * Header, the routed screen, and a bottom bar.
 *
 * A bottom bar rather than a side rail because this is used one-handed, on a
 * phone, often between sets: every destination is one thumb-reach away. On a
 * desktop the same column is simply centred.
 */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslocoDirective, Icon, AppLogo, ConnectionChip, AppMenu, PwaStatus],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <header class="sticky top-0 z-40 border-b border-edge bg-panel/95 backdrop-blur">
        <div class="mx-auto flex h-14 max-w-3xl items-center gap-2 px-4">
          <a routerLink="/" class="flex min-w-0 items-center gap-2.5">
            <app-logo class="h-6 shrink-0 text-ink"></app-logo>
            <span class="truncate text-base font-bold text-ink">{{ t('app.title') }}</span>
          </a>
          <div class="ms-auto flex shrink-0 items-center gap-2">
            <app-connection-chip></app-connection-chip>
            <app-menu></app-menu>
          </div>
      </div>
      </header>

      @if (preparingOffline()) {
        <!-- The first visit downloads the whole library in the background. -->
        <div class="border-b border-edge bg-brand-light">
          <p class="mx-auto flex max-w-3xl items-center gap-2 px-4 py-2 text-xs text-ink">
            <sa-icon class="shrink-0 text-brand" icon="cloud-download" [size]="16"></sa-icon>
            {{ t('fit.pwa.preparingBanner') }}
          </p>
        </div>
      }

      <main class="mx-auto max-w-3xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4">
        <router-outlet />
      </main>

      <app-pwa-status></app-pwa-status>

      <nav
        class="fixed inset-x-0 bottom-0 z-40 border-t border-edge bg-panel/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
        [attr.aria-label]="t('fit.nav.label')"
      >
        <div class="mx-auto grid max-w-3xl grid-cols-5">
          @for (item of nav; track item.link) {
            <a
              [routerLink]="item.link"
              routerLinkActive="!text-brand"
              [routerLinkActiveOptions]="item.exact ? exactPath : subtree"
              #rla="routerLinkActive"
              [attr.aria-current]="rla.isActive ? 'page' : null"
              class="flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-ink-secondary"
            >
              <sa-icon [icon]="item.icon" [size]="22"></sa-icon>
              {{ t(item.labelKey) }}
            </a>
          }
        </div>
      </nav>
    </ng-container>
  `,
})
export class Shell {
  private readonly pwa = inject(PwaService);

  protected readonly nav: readonly NavItem[] = [
    { link: '/', icon: 'home', labelKey: 'fit.nav.today', exact: true },
    { link: '/foods', icon: 'food', labelKey: 'fit.nav.foods', exact: false },
    { link: '/exercises', icon: 'dumbbell', labelKey: 'fit.nav.exercises', exact: false },
    { link: '/report', icon: 'chart-up', labelKey: 'fit.nav.report', exact: false },
    { link: '/profile', icon: 'user', labelKey: 'fit.nav.profile', exact: false },
  ];

  /**
   * Today matches its path exactly but IGNORES the query: its tabs live in
   * `?tab_url=`, and a plain `exact` would un-highlight Today on every tab but the first.
   */
  protected readonly exactPath: IsActiveMatchOptions = { paths: 'exact', queryParams: 'ignored', matrixParams: 'ignored', fragment: 'ignored' };
  protected readonly subtree: IsActiveMatchOptions = { paths: 'subset', queryParams: 'ignored', matrixParams: 'ignored', fragment: 'ignored' };

  protected readonly preparingOffline = computed(
    () => this.pwa.offlineSupported() && !this.pwa.offlineReady() && this.pwa.online(),
  );
}
