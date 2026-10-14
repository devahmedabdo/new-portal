import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { AppLogo } from './app-logo';

/**
 * The portal's identity mark, drawn the way the fitness app draws its own: the
 * house mark in the ink colour beside the app's name in bold.
 *
 * Deliberately names the platform rather than a lab: this app has no tenant
 * context, and reading the wrong one into the chrome is exactly the confusion a
 * multi-tenant operator console must avoid.
 *
 * The mark sits in a `size-9` box so it shares an axis with the rail's icons,
 * and is `h-5` rather than fitness's `h-6` because the collapsed rail is 36px
 * wide: at `h-6` the cropped mark is 42px and the rail would clip it.
 */
@Component({
  selector: 'app-brand',
  imports: [AppLogo, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div *transloco="let t" class="flex items-center gap-3">
      <span class="flex size-9 shrink-0 items-center justify-center">
        <app-logo class="h-5 text-ink"></app-logo>
      </span>
      @if (showText()) {
        <span class="truncate text-base font-bold text-ink">{{ t('app.title') }}</span>
      }
    </div>
  `,
})
export class Brand {
  readonly showText = input<boolean>(true);
}
