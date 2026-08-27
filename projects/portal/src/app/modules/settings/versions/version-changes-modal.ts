import { DIALOG_DATA } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalShell } from '@space-ui/modal';
import { Tone } from '@space-ui/ui';

import { AppVersionChange, AppVersionRow } from '../data-access/settings.models';

export interface VersionChangesData {
  row: AppVersionRow;
}

/** One entry, with the empty ones already recognised as such. */
interface ChangeEntry {
  content: string;
  /** True when the markup carries no text — an editor saved untouched. */
  blank: boolean;
  author: string;
  at?: string;
}

@Component({
  selector: 'app-version-changes-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, ModalShell, Tone],
  styles: `
    /*
     * The dotted spine from the activity log, anchored to the dot instead of
     * an icon chip. Every entry but the last carries it down to the next.
     */
    .sa-changes-log > .entry:not(:last-of-type)::after {
      content: '';
      position: absolute;
      inset-inline-start: 4px;
      top: 1.25rem;
      height: 100%;
      border-inline-start: 1px dotted var(--edge-strong);
    }
  `,
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell
        [title]="t('hd.settings.versions.changesTitle')"
        [subtitle]="row.name + ' — ' + row.version"
        size="lg"
        variant="top"
      >
        @if (entries().length) {
          <div class="sa-changes-log flex flex-col gap-6">
            @for (entry of entries(); track $index) {
              <div class="entry relative flex items-start gap-4">
                <!--
                  A dot rather than an icon chip: every entry here is the same
                  kind of event, so an icon would repeat down the column
                  without ever distinguishing one from another.
                -->
                <span class="mt-2 size-2.5 shrink-0 rounded-full bg-success-500 dark:bg-success-400"></span>

                <div class="min-w-0 grow font-medium">
                  <span class="text-sm text-ink-secondary">
                    {{ entry.at ? (entry.at | date: 'yyyy-MM-dd HH:mm') : '—' }}
                    @if (entry.author !== '—') {
                      {{ t('hd.log.by') }} <span class="text-ink">{{ entry.author }}</span>
                    }
                  </span>

                  <sa-tone color="neutral" classes="mt-2 block rounded-lg px-4 py-2 text-sm">
                    @if (entry.blank) {
                      <span class="text-ink-muted">
                        {{ t('hd.settings.versions.blankNote') }}
                      </span>
                    } @else {
                      <div class="release-notes" [innerHTML]="entry.content"></div>
                    }
                  </sa-tone>
                </div>
              </div>
            }
          </div>
        } @else {
          <p class="py-6 text-center text-sm text-ink-muted">
            {{ t('hd.settings.versions.noChanges') }}
          </p>
        }
      </sa-modal-shell>
    </ng-container>
  `,
})
export class VersionChangesModal {
  protected readonly row = inject<VersionChangesData>(DIALOG_DATA).row;

  /**
   * The changelog, newest first.
   *
   * The API appends and never prunes, so this runs to dozens of entries going
   * back years — the most recent note is the one anyone opening this wants,
   * and it is the last one in the payload.
   */
  protected readonly entries = computed<ChangeEntry[]>(() =>
    [...(this.row.changes ?? [])].reverse().map((change) => toEntry(change)),
  );
}

function toEntry(change: AppVersionChange): ChangeEntry {
  const content = change.content ?? '';
  return {
    content,
    // Years of these exist: an editor opened, saved, and never written in.
    // They are kept rather than filtered — the date and author still say the
    // version was republished — but they are not dressed up as release notes.
    blank: !content.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim(),
    author: change.updater?.name || '—',
    at: change.updater?.created_at,
  };
}
