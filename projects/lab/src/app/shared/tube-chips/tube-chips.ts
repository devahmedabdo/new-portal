import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { tubesOf } from '@space/core-lab-catalogue';
import { LocalizedPipe } from '@space/core-translate';

/**
 * The tubes a test is drawn into, each with the colour of its cap.
 *
 * The colour is what a phlebotomist reaches for, so it belongs wherever a tube
 * is READ — the catalogue list, a visit's items, the collection dialog. It never
 * reaches a printed label: those come off a monochrome thermal printer, where a
 * coloured dot prints grey.
 *
 * A test that names no tube shows `fallback` — its sample type, usually, which
 * is what its visit then groups by.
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
  /** Shown when the test names no tube. */
  readonly fallback = input('—');

  /** A code this version of the app has never heard of prints nothing, rather than a blank chip. */
  protected readonly tubes = computed(() => tubesOf(this.codes()));
}
