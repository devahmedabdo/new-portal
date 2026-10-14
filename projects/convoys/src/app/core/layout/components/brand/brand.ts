import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';

import { SettingsStore } from '../../../data/settings.store';
import { LogoMark } from './logo-mark';

/**
 * The mark, and optionally the name beside it.
 *
 * The second line is the lab's own name from settings rather than the product
 * name: on a shared convoy tablet the useful identity is "whose lab is this",
 * and it is the same string that heads every printed receipt.
 */
@Component({
  selector: 'app-brand',
  imports: [RouterLink, TranslocoDirective, LogoMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a
      *transloco="let t"
      routerLink="/"
      class="flex h-9 shrink-0 items-center gap-2 overflow-hidden"
      [attr.aria-label]="t('app.brandName')"
    >
      <app-logo-mark class="shrink-0 text-brand" [size]="34"></app-logo-mark>
      @if (showText()) {
        <span class="min-w-0 leading-tight">
          <span class="block truncate text-sm font-semibold text-ink">{{ t('app.brandName') }}</span>
          <span class="block truncate text-[11px] text-ink-secondary">{{ labName() }}</span>
        </span>
      }
    </a>
  `,
})
export class Brand {
  readonly showText = input<boolean>(true);
  protected readonly labName = inject(SettingsStore).labName;
}
