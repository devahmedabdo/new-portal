import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { Alert, Btn, Selection } from '@space/ui';
import { ModalShell } from '@space/ui-modal';
import { Subscription, timer } from 'rxjs';
import { switchMap } from 'rxjs/operators';

import { MergeApi } from './data-access/merge.api';
import { MergeAllFilters, MergeAllPreview, MergeJob, MergeKind } from './data-access/merge.models';

export interface MergeAllData {
  kind: MergeKind;
  /** The list's filters as it stands: what «دمج الكل» merges. */
  filters: MergeAllFilters;
}

/** How often a running merge is asked how far it got. */
const POLL_MS = 1500;

/**
 * «دمج الكل» — every group of the duplicates list merged at once (the owner,
 * 2026-12-01: «دمج كل الجدول … عندي أكثر من ٥٠٠٠ صف»). First what it would do
 * — names, files, files of both sexes — with the list's filters; then a box
 * saying the person read it; then the server's run, followed here until done.
 *
 * Each name keeps its most-visited file; files of both sexes take the sex with
 * the most visits. Closing the window does not stop the run: opening it again
 * shows where it got to. Closes with `true` once a run finished, so the lists
 * read themselves again.
 */
@Component({
  selector: 'app-merge-all-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, DecimalPipe, ModalShell, Btn, Alert, Selection],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell size="lg" variant="top" [title]="t('lis.merge.all.title')" [loading]="loading()" [error]="error()"
        [busy]="starting()" data-merge-all-modal>
        @if (job(); as run) {
          <!-- The run: where it got to. -->
          <div class="grid gap-3" data-merge-all-progress>
            <div class="flex items-center justify-between text-sm">
              <span class="font-medium text-ink">{{ t('lis.merge.all.state.' + run.state) }}</span>
              <span class="tabular-nums text-ink-secondary">{{ run.done | number }} / {{ run.total | number }}</span>
            </div>
            <div class="h-3 w-full overflow-hidden rounded-full bg-panel-secondary">
              <div class="h-full rounded-full transition-all duration-500"
                [class]="run.state === 'running' ? 'bg-warning-500' : run.failed ? 'bg-error-500' : 'bg-success-500'"
                [style.width.%]="percent()"></div>
            </div>
            <p class="text-sm text-ink" data-merge-all-counts>
              {{ t('lis.merge.all.counts', { merged: (run.merged | number), skipped: (run.skipped | number), failed: (run.failed | number) }) }}
            </p>
            @if (run.state === 'running') {
              <p class="text-xs text-ink-secondary">{{ t('lis.merge.all.closeNote') }}</p>
            }
            @if (run.state === 'interrupted') {
              <sa-alert color="warning">{{ t('lis.merge.all.interruptedHint') }}</sa-alert>
            }
            @if (run.errors.length) {
              <div class="grid gap-1 text-xs text-error-700 dark:text-error-300" data-merge-all-errors>
                @for (line of run.errors; track $index) {
                  <span>{{ line }}</span>
                }
              </div>
            }
          </div>
        } @else if (preview(); as p) {
          <!-- Before: what it would do. -->
          <div class="grid gap-3" data-merge-all-preview>
            @if (p.groups) {
              <p class="text-sm text-ink">
                {{ t('lis.merge.all.' + kind + '.summary', { groups: (p.groups | number), files: (p.files | number), merged: (p.merged | number) }) }}
              </p>
              @if (p.mixedSex) {
                <sa-alert color="warning" data-merge-all-mixed>{{ t('lis.merge.all.mixedSex', { count: (p.mixedSex | number) }) }}</sa-alert>
              }
              @if (filtered) {
                <sa-alert color="primary">{{ t('lis.merge.all.filtered') }}</sa-alert>
              }
              <sa-alert color="error">{{ t('lis.merge.all.noUndo') }}</sa-alert>
              <sa-selection type="checkbox" color="error" [ngModel]="sure()" (ngModelChange)="sure.set(!!$event)" data-merge-all-sure>
                {{ t('lis.merge.all.sure', { merged: (p.merged | number) }) }}
              </sa-selection>
            } @else {
              <p class="text-sm text-ink-secondary" data-merge-all-nothing>{{ t('lis.merge.all.nothing') }}</p>
            }
          </div>
        }

        <div modalFooter class="flex w-full justify-end gap-2">
          <sa-btn (clicked)="close()">{{ t(job() && job()!.state !== 'running' ? 'lis.merge.close' : 'common.cancel') }}</sa-btn>
          @if (!job() && preview()?.groups) {
            <sa-btn variant="primary" color="error" icon="merge" [disabled]="!sure() || starting()" [loading]="starting()"
              (clicked)="start()" data-merge-all-start>
              {{ t('lis.merge.all.start', { groups: (preview()!.groups | number) }) }}
            </sa-btn>
          }
          @if (job()?.state === 'interrupted') {
            <sa-btn variant="primary" color="warning" icon="merge" (clicked)="again()" data-merge-all-again>
              {{ t('lis.merge.all.again') }}
            </sa-btn>
          }
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class MergeAllModal {
  private readonly data = inject<MergeAllData>(DIALOG_DATA);
  private readonly ref = inject<DialogRef<boolean | undefined>>(DialogRef);
  private readonly api = inject(MergeApi);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly kind = this.data.kind;
  protected readonly filtered = Object.keys(this.data.filters).length > 0;

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly preview = signal<MergeAllPreview | null>(null);
  protected readonly job = signal<MergeJob | null>(null);
  protected readonly sure = signal(false);
  protected readonly starting = signal(false);
  /** A run finished while this window was open: the lists read themselves again on close. */
  private finished = false;
  private polling?: Subscription;

  protected readonly percent = computed(() => {
    const run = this.job();
    return run && run.total ? Math.round((run.done * 100) / run.total) : 0;
  });

  constructor() {
    // A run already going (opened again after closing): show it, never a second start.
    this.api
      .latestJob(this.kind)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (run) => (run?.state === 'running' ? this.follow(run) : this.loadPreview()),
        error: () => this.loadPreview(),
      });
  }

  private loadPreview(): void {
    this.loading.set(true);
    this.api
      .allPreview(this.kind, this.data.filters)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (preview) => {
          this.preview.set(preview);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.error.set(this.messageOf(error));
          this.loading.set(false);
        },
      });
  }

  protected start(): void {
    if (!this.sure() || this.starting()) return;
    this.starting.set(true);
    this.api
      .startAll(this.kind, this.data.filters)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (run) => {
          this.starting.set(false);
          this.follow(run);
        },
        error: (error: unknown) => {
          this.starting.set(false);
          this.error.set(this.messageOf(error));
        },
      });
  }

  /** An interrupted run started again: it takes only what is left. */
  protected again(): void {
    this.job.set(null);
    this.sure.set(false);
    this.loadPreview();
  }

  private follow(run: MergeJob): void {
    this.loading.set(false);
    this.job.set(run);
    if (run.state !== 'running') {
      this.finished = true;
      return;
    }
    this.polling?.unsubscribe();
    this.polling = timer(POLL_MS, POLL_MS)
      .pipe(
        switchMap(() => this.api.latestJob(this.kind)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((latest) => {
        if (!latest) return;
        this.job.set(latest);
        if (latest.state !== 'running') {
          this.finished = true;
          this.polling?.unsubscribe();
        }
      });
  }

  protected close(): void {
    this.polling?.unsubscribe();
    this.ref.close(this.finished || this.job()?.state === 'running' ? true : undefined);
  }

  private messageOf(error: unknown): string {
    return error instanceof ApiError ? error.message : this.transloco.translate('common.error');
  }
}
