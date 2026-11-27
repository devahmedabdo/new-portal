import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn, Loading } from '@space/ui';

import { ReleaseNoteCard } from '../../core/release-notes/release-note-card';
import { ReleaseNote, ReleaseNotesApi } from '../../core/release-notes/release-notes';

/**
 * Updates (`/updates`) — every release note the platform has published,
 * newest first: what the "what's new" window showed once, kept to come back
 * to. Where the bell's "new update" row and the user menu's "What's new" lead.
 * Any signed-in user; no permission.
 */
@Component({
  selector: 'app-updates-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ReleaseNoteCard, Alert, Btn, Loading],
  template: `
    <ng-container *transloco="let t">
      @if (loading()) {
        <sa-loading></sa-loading>
      } @else if (failed()) {
        <sa-alert color="error" icon="circle-warning" data-updates-failed>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span>{{ t('lis.releaseNotes.loadFailed') }}</span>
            <sa-btn icon="reload" (clicked)="load()">{{ t('lis.releaseNotes.retry') }}</sa-btn>
          </div>
        </sa-alert>
      } @else if (!notes().length) {
        <div class="rounded-xl border border-edge bg-panel p-8 text-center text-sm text-ink-secondary" data-updates-empty>
          {{ t('lis.releaseNotes.empty') }}
        </div>
      } @else {
        <div class="mx-auto flex max-w-3xl flex-col gap-4">
          @for (note of notes(); track note._id) {
            <section class="rounded-xl border border-edge bg-panel p-5">
              <app-release-note-card [note]="note"></app-release-note-card>
            </section>
          }
        </div>
      }
    </ng-container>
  `,
})
export class UpdatesPage {
  private readonly api = inject(ReleaseNotesApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly notes = signal<ReleaseNote[]>([]);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (notes) => {
          this.notes.set(notes ?? []);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }
}
