import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ThemeService } from '@space/core-bootstrap';
import { LangService } from '@space/core-translate';
import { Icon, MenuItem, Popup, Selection } from '@space/ui';

/**
 * Theme and language — nobody signs in, so the set-once choices live here.
 *
 * Switching language reloads the page (LangService does), which drops the
 * room's socket; the room page simply joins again on load.
 */
@Component({
  selector: 'app-menu',
  imports: [TranslocoDirective, Popup, MenuItem, Icon, Selection],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sa-popup *transloco="let t" [auto_close]="false" header_class="block" [width]="230">
      <button
        popup-trigger
        type="button"
        class="flex size-10 cursor-pointer items-center justify-center rounded-xl text-ink-secondary hover:bg-panel-hover hover:text-ink"
        [attr.aria-label]="t('party.menu.title')"
        data-app-menu
      >
        <sa-icon icon="sliders-horizontal" [size]="20"></sa-icon>
      </button>

      <!-- The row toggles as a whole, so the switch is display-only. -->
      <menu-item icon="moon" (clicked)="toggleTheme()">
        {{ t('app.darkMode') }}
        <sa-selection end-selection size="s" class="pointer-events-none" [tabindex]="-1" [checked]="isDark()"></sa-selection>
      </menu-item>

      <menu-item icon="lang" (clicked)="lang.toggle()">
        {{ t('party.menu.language') }}
        <span end-badge class="text-xs text-ink-secondary">{{ lang.lang() === 'ar' ? 'العربية' : 'English' }}</span>
      </menu-item>
    </sa-popup>
  `,
})
export class AppMenu {
  protected readonly lang = inject(LangService);
  private readonly theme = inject(ThemeService);

  /** "Dark" covers `system` resolving to dark, so the switch agrees with the screen. */
  protected readonly isDark = computed(
    () =>
      this.theme.mode() === 'dark' ||
      (this.theme.mode() === 'system' && globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches === true),
  );

  protected toggleTheme(): void {
    this.theme.set(this.isDark() ? 'light' : 'dark');
  }
}
