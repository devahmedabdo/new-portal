import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Icon } from '@space-ui/ui';

/**
 * The ERP's identity mark.
 *
 * It names the system, not the factory: there is exactly one installation and
 * one site, so there is no tenant name to read into the chrome and nothing for
 * it to be wrong about.
 *
 * An `<sa-icon>` rather than an `<img>`, unlike the RETM apps: those ship a
 * three-colour logo that a `currentColor` sprite would flatten. This mark is
 * monochrome, so the sprite is the right home for it and it inherits the theme.
 */
@Component({
  selector: 'app-brand',
  imports: [Icon, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div *transloco="let t" class="flex items-center gap-3">
      <sa-icon
        [size]="20"
        class="size-9 shrink-0 flex items-center justify-center rounded-lg border border-edge"
        icon="warehouse"
      ></sa-icon>
      @if (showText()) {
        <div class="grow whitespace-nowrap">
          <span class="font-medium">{{ t('app.brandName') }}</span> <br />
          <span class="text-xs text-ink-muted">{{ t('app.tagline') }}</span>
        </div>
      }
    </div>
  `,
})
export class Brand {
  readonly showText = input<boolean>(true);
}
