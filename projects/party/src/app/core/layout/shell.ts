import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Icon } from '@space/ui';

import { AppMenu } from './app-menu';

/** A header and the routed screen — three screens need no more navigation than that. */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslocoDirective, Icon, AppMenu],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <header class="sticky top-0 z-40 border-b border-edge bg-panel/95 backdrop-blur">
        <div class="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4">
          <a routerLink="/" class="flex min-w-0 items-center gap-2" data-shell-home>
            <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-white">
              <sa-icon icon="tv" [size]="18"></sa-icon>
            </span>
            <span class="truncate text-base font-bold text-ink">{{ t('app.title') }}</span>
          </a>
          <nav class="ms-auto flex shrink-0 items-center gap-1">
            <a
              routerLink="/find"
              routerLinkActive="!text-ink bg-panel-hover"
              class="hidden items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-ink-secondary hover:bg-panel-hover hover:text-ink sm:flex"
              data-shell-find
            >
              <sa-icon icon="search" [size]="16"></sa-icon>
              {{ t('party.nav.find') }}
            </a>
            <app-menu></app-menu>
          </nav>
        </div>
      </header>

      <main class="mx-auto max-w-6xl px-4 pb-16 pt-5">
        <router-outlet />
      </main>
    </ng-container>
  `,
})
export class Shell {}
