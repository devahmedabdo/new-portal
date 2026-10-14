import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ThemeService } from '@space/core-bootstrap';
import { LangService } from '@space/core-translate';
import { Icon, MenuItem, Popup, Selection } from '@space/ui';

import { Toaster } from '../../shared/toaster';
import { PwaService } from '../pwa/pwa.service';

/** The set-once choices: theme, language, install — nobody signs in, so they live here. */
@Component({
  selector: 'app-menu',
  imports: [TranslocoDirective, Popup, MenuItem, Icon, Selection, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sa-popup *transloco="let t" #menu [auto_close]="false" header_class="block" [width]="240">
      <button
        popup-trigger
        type="button"
        class="flex size-10 cursor-pointer items-center justify-center rounded-xl text-ink-secondary hover:bg-panel-hover hover:text-ink"
        [attr.aria-label]="t('fit.menu.title')"
      >
        <sa-icon icon="sliders-horizontal" [size]="20"></sa-icon>
      </button>

      <!-- The row toggles as a whole, so the switch is display-only. -->
      <menu-item icon="moon" (clicked)="toggleTheme()">
        {{ t('app.darkMode') }}
        <sa-selection
          end-selection
          size="s"
          class="pointer-events-none"
          [tabindex]="-1"
          [checked]="isDark()"
        ></sa-selection>
      </menu-item>

      <menu-item icon="lang" (clicked)="lang.toggle()">
        {{ t('fit.menu.language') }}
        <span end-badge class="text-xs text-ink-secondary">
          {{ lang.lang() === 'ar' ? 'العربية' : 'English' }}
        </span>
      </menu-item>

      @if (pwa.installable()) {
        <menu-item icon="cloud-download" (clicked)="install(menu)">
          {{ t('fit.pwa.install') }}
        </menu-item>
      }

      <menu-item icon="user" routerLink="/profile" (clicked)="menu.close()">
        {{ t('fit.profile.title') }}
      </menu-item>
    </sa-popup>
  `,
})
export class AppMenu {
  protected readonly lang = inject(LangService);
  protected readonly pwa = inject(PwaService);

  private readonly theme = inject(ThemeService);
  private readonly toaster = inject(Toaster);

  /** "Dark" covers `system` resolving to dark, so the switch agrees with the screen. */
  protected readonly isDark = computed(
    () =>
      this.theme.mode() === 'dark' ||
      (this.theme.mode() === 'system' &&
        globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches === true),
  );

  protected toggleTheme(): void {
    this.theme.set(this.isDark() ? 'light' : 'dark');
  }

  protected async install(menu: Popup): Promise<void> {
    menu.close();
    if (await this.pwa.install()) this.toaster.success('fit.pwa.installed');
  }
}
