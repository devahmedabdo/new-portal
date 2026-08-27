import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Color, Icon, Tone } from '@space-ui/ui';

import { MentionText } from '../mention-text/mention-text';
import { TimeAgoPipe } from '../time-ago.pipe';

/**
 * How the API decorates a log entry. Both are optional and both have a
 * fallback, so a new entry type the backend invents still renders sensibly
 * instead of blank.
 */
export interface ActivityStyle {
  icon?: string | null;
  color?: Color | string | null;
}

/** One entry in a log feed — a ticket's timeline, a client's service log. */
export interface ActivityEntry {
  /** Already-resolved heading for the entry. */
  title?: string | null;
  /** May contain mention markup — rendered through `<app-mention-text>`. */
  body?: string | null;
  author?: string | null;
  at?: string | null;
  style?: ActivityStyle | null;
}

const FALLBACK_ICON = 'file';
const FALLBACK_COLOR: Color = 'success';

/**
 * The shared log feed: round icon chip, a dotted spine joining the entries, and
 * a tinted note block — the same shape the RETM ticket view has always had.
 *
 * The icon and colour come from the server (`style.icon`, `style.color`), which
 * is why this is one component rather than a per-feature copy: the ticket
 * timeline and the client service log speak the same vocabulary. The old code
 * hardcoded a type→icon map and a `type-N` CSS class per colour, so every new
 * entry type meant a frontend release.
 *
 * `<sa-tone>` carries the colour on both the chip and the note, so the light
 * and dark shade pairs come from one place and no `dark:` variant is written
 * here at all.
 */
@Component({
  selector: 'app-activity-log',
  imports: [TranslocoDirective, Tone, Icon, MentionText, TimeAgoPipe],
  styleUrl: './activity-log.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div *transloco="let t" class="sa-activity-log flex flex-col gap-6">
      @for (entry of entries(); track $index) {
        <div class="entry relative flex items-start gap-4">
          <sa-tone
            [color]="colorOf(entry)"
            classes="flex size-12 shrink-0 items-center justify-center rounded-full"
          >
            <sa-icon [icon]="iconOf(entry)" [size]="20"></sa-icon>
          </sa-tone>

          <div class="min-w-0 grow font-medium">
            @if (entry.title) {
              <span class="block">{{ entry.title }}</span>
            }

            <span class="text-sm text-ink-secondary">
              @if (entry.at) {
                {{ entry.at | timeAgo }}
              }
              @if (entry.author) {
                {{ t('hd.log.by') }} <span class="text-ink">{{ entry.author }}</span>
              }
            </span>

            <sa-tone
              [color]="colorOf(entry)"
              classes="mt-2 block rounded-lg px-4 py-2 text-sm"
            >
              @if (entry.body) {
                <app-mention-text [body]="entry.body"></app-mention-text>
              } @else {
                {{ t('hd.log.noNote') }}
              }
            </sa-tone>
          </div>
        </div>
      } @empty {
        <p class="py-4 text-center text-ink-muted">{{ t('hd.log.empty') }}</p>
      }
    </div>
  `,
})
export class ActivityLog {
  readonly entries = input<readonly ActivityEntry[]>([]);

  protected iconOf(entry: ActivityEntry): string {
    return entry.style?.icon || FALLBACK_ICON;
  }

  protected colorOf(entry: ActivityEntry): Color {
    return (entry.style?.color as Color) || FALLBACK_COLOR;
  }
}
