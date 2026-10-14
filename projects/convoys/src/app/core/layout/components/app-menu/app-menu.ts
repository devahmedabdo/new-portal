import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ThemeService } from '@space/core-bootstrap';
import { LangService } from '@space/core-translate';
import { Icon, MenuItem, Popup, Selection } from '@space/ui';

import { Toaster } from '../../../../shared/toaster';
import { PwaService } from '../../../pwa/pwa.service';

/**
 * The preferences menu: theme, language, install.
 *
 * There is no user menu to hang these off — nobody signs in — so this is where
 * the set-once choices live. Install sits here rather than as permanent header
 * chrome because the button disappears the moment it is used, and a control
 * that vanishes should not be one that reserves space.
 */
@Component({
  selector: 'app-menu',
  imports: [TranslocoDirective, Popup, MenuItem, Icon, Selection, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sa-popup *transloco="let t" #menu [auto_close]="false" header_class="block" [width]="240">
      <button
        popup-trigger
        type="button"
        class="flex size-9 cursor-pointer items-center justify-center rounded-lg text-ink-secondary hover:bg-panel-hover hover:text-ink"
        [attr.aria-label]="t('cv.settings.title')"
      >
        <sa-icon icon="sliders-horizontal" [size]="20"></sa-icon>
      </button>

      <!--
        The row toggles as a whole, so the switch is display-only — letting it
        handle its own click would fire the toggle twice.
      -->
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
        {{ t('cv.settings.language') }}
        <span end-badge class="text-xs text-ink-secondary">
          {{ lang.lang() === 'ar' ? 'العربية' : 'English' }}
        </span>
      </menu-item>

      @if (pwa.installable()) {
        <menu-item icon="cloud-download"  (clicked)="install(menu)">
          {{ t('cv.pwa.install') }}
        </menu-item>
      }

      <menu-item icon="settings"  routerLink="/settings" (clicked)="menu.close()">
        {{ t('cv.settings.title') }}
      </menu-item>
    </sa-popup>
  `,
})
export class AppMenu {
  protected readonly lang = inject(LangService);
  protected readonly pwa = inject(PwaService);

  private readonly theme = inject(ThemeService);
  private readonly toaster = inject(Toaster);

  /**
   * "Dark" covers `system` resolving to dark, so the switch agrees with what
   * is on screen rather than with the stored preference.
   */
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
    const accepted = await this.pwa.install();
    if (accepted) {
      this.toaster.success('cv.pwa.installed');
    }
  }
}
