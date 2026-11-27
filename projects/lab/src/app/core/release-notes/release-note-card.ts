import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Badge } from '@space/ui';

import { ReleaseNote, ReleaseNoteItemKind } from './release-notes';

/** The badge colour of each kind of line. */
const KIND_COLOR: Record<ReleaseNoteItemKind, 'success' | 'primary' | 'warning'> = {
  new: 'success',
  improved: 'primary',
  fixed: 'warning',
};

/**
 * One release note as the laboratory reads it: its title and date, the line
 * under it, and each change with what kind of change it is. Shared by the
 * "what's new" window and the Updates page, so both say it the same way.
 */
@Component({
  selector: 'app-release-note-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, LocalizedPipe, Badge, DatePipe],
  template: `
    <article *transloco="let t" class="flex flex-col gap-3" data-release-note>
      <header class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="text-base font-semibold text-ink">{{ note().title | localized }}</h3>
        <time class="text-xs text-ink-secondary" [attr.datetime]="note().publishedAt">
          {{ note().publishedAt | date: 'yyyy-MM-dd' }}
        </time>
      </header>
      @if (summary(); as line) {
        <p class="text-sm text-ink-secondary">{{ line | localized }}</p>
      }
      <ul class="flex flex-col gap-2">
        @for (item of note().items; track $index) {
          <li class="flex items-start gap-3" data-release-note-item>
            <sa-badge class="shrink-0" [color]="color(item.kind)" [full_rounded]="true">
              {{ t('lis.releaseNotes.kind.' + item.kind) }}
            </sa-badge>
            <span class="text-sm leading-6 text-ink">{{ item.text | localized }}</span>
          </li>
        }
      </ul>
    </article>
  `,
})
export class ReleaseNoteCard {
  readonly note = input.required<ReleaseNote>();

  /** The optional line under the title, each language filled from the other when only one was written. */
  protected readonly summary = computed(() => {
    const line = this.note().summary;
    const ar = line?.ar?.trim() ?? '';
    const en = line?.en?.trim() ?? '';
    return ar || en ? { ar: ar || en, en: en || ar } : null;
  });

  protected color(kind: ReleaseNoteItemKind) {
    return KIND_COLOR[kind] ?? 'primary';
  }
}
