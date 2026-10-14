import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Icon } from '@space/ui';

/**
 * What to do with a `blob:` address (see `blob-url.ts`): why it cannot play
 * here, and the three steps that find the stream behind it.
 */
@Component({
  selector: 'app-blob-help',
  imports: [TranslocoDirective, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div *transloco="let t" class="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-ink" data-blob-help>
      <p class="flex items-center gap-2 font-semibold">
        <sa-icon class="shrink-0 text-amber-600 dark:text-amber-400" icon="triangle-info" [size]="18"></sa-icon>
        {{ t('party.blob.title') }}
      </p>
      <p class="mt-2 text-ink-secondary">
        {{ t('party.blob.why') }}
        @if (site()) {
          {{ t('party.blob.from', { site: site() }) }}
        }
      </p>
      <ol class="mt-3 list-decimal space-y-1.5 ps-5">
        <li>{{ t('party.blob.step1') }}</li>
        <li>{{ t('party.blob.step2') }}</li>
        <li>{{ t('party.blob.step3') }}</li>
      </ol>
      <p class="mt-3 text-xs text-ink-secondary">{{ t('party.blob.orFind') }}</p>
      <p class="mt-1 text-xs text-ink-secondary">{{ t('party.blob.limits') }}</p>
    </div>
  `,
})
export class BlobHelp {
  /** The site that made the blob address, when it names one. */
  readonly site = input<string>('');
}
