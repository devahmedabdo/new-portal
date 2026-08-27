import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

/**
 * The RETM mark.
 *
 * An `<img>` rather than an `<sa-icon>` on purpose: the logo is three fixed
 * brand colours, and the sprite is a `currentColor` system — putting it there
 * would either flatten it to one colour or leak hardcoded hex into a sheet
 * that has none.
 */
@Component({
  selector: 'app-brand',
  imports: [TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div *transloco="let t" class="flex items-center gap-3">
      <img
        src="brand/logo-mini.svg"
        [attr.alt]="t('app.brandName')"
        class="size-9 shrink-0 "
      />
      @if (showText()) {
        <div class="grow whitespace-nowrap">
          <span class="font-medium">{{ t('app.brandName') }}</span> <br />
          <!-- <span class="text-xs text-ink-muted">{{ t('app.tagline') }}</span> -->
        </div>
      }
    </div>
  `,
})
export class Brand {
  readonly showText = input<boolean>(true);
}
