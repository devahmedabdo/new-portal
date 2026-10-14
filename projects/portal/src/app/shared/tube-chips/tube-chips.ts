import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { tubesOf } from '@space/core-lab-catalogue';
import { LocalizedPipe } from '@space/core-translate';

/**
 * The tubes a template test is drawn into, each with the colour of its cap —
 * the same chips the dashboard shows, over the same shared table, so a design
 * reads here as it will read in a laboratory that imports it.
 */
@Component({
  selector: 'app-tube-chips',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LocalizedPipe],
  host: { class: 'inline-flex flex-wrap items-center gap-1' },
  template: `
    @for (tube of tubes(); track tube.code) {
      <span class="inline-flex items-center gap-1 rounded-full border border-edge px-2 py-0.5 text-xs text-ink"
        data-tube-chip>
        <span class="inline-block size-2 shrink-0 rounded-full" [style.background-color]="tube.color"></span>
        {{ tube.name | localized }}
      </span>
    } @empty {
      <span class="text-ink-secondary">{{ fallback() }}</span>
    }
  `,
})
export class TubeChips {
  readonly codes = input<readonly string[] | null | undefined>(null);
  readonly fallback = input('—');

  protected readonly tubes = computed(() => tubesOf(this.codes()));
}
