import { DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { LocalizedPipe } from '@space/core-translate';
import { ReportSheet, VisitReport, sampleReport } from '@lab-shared/reports';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, Loading, ToastService } from '@space/ui';

import { ObjectId } from '../../../core/models/lis.models';
import { ReportTemplatesApi } from '../data-access/reports.api';
import { LabLetterhead, LetterheadLibraryItem } from '../data-access/reports.models';

/** The sample report with its one-line analyses only — the two virology tests. */
export function shortSample(): VisitReport {
  const sample = sampleReport();
  const short = sample.tests.filter((test) => test.parameters.length === 1);
  return { ...sample, tests: short.length ? short.slice(0, 2) : sample.tests.slice(0, 1) };
}

/**
 * The platform's ready letterheads, and taking one.
 *
 * A different decision from importing a report DESIGN, which is why it is a
 * screen of its own rather than another switch in that modal: importing a
 * design makes a new template and changes how the results are laid out, while
 * this replaces the header and footer — and only those — for every template the
 * laboratory already has.
 *
 * That reach is the reason the warning is not a footnote: there is no undo, and
 * the letterhead a laboratory spent an afternoon on is what gets replaced.
 *
 * Closes with the lab's new letterhead, which the page sets into its form.
 */
@Component({
  selector: 'app-letterhead-library-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    ModalShell,
    Btn,
    Alert,
    Loading,
    LocalizedPipe,
    ReportSheet,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell
        [title]="t('lis.letterhead.library.title')"
        size="xl"
        variant="top"
        [busy]="importing()"
      >
        @if (loading()) {
          <sa-loading classes="h-40"></sa-loading>
        } @else if (loadFailed()) {
          <div class="flex flex-col items-start gap-2">
            <sa-alert color="error">{{ t('lis.letterhead.library.loadFailed') }}</sa-alert>
            <sa-btn icon="reload" (clicked)="load()">{{ t('common.retry') }}</sa-btn>
          </div>
        } @else {
          <sa-alert color="warning" class="mb-3 block">
            {{ t('lis.letterhead.library.replaceWarning') }}
          </sa-alert>

          @if (error(); as message) {
            <sa-alert color="error" class="mb-3 block">{{ message }}</sa-alert>
          }

          <div class="grid gap-4 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
            <ul class="grid content-start gap-2">
              @for (row of letterheads(); track row._id) {
                <li>
                  <button
                    type="button"
                    class="w-full rounded-lg border p-3 text-start hover:bg-panel-hover"
                    [class.border-primary-500]="row._id === selectedId()"
                    [class.border-edge]="row._id !== selectedId()"
                    (click)="selectedId.set(row._id)"
                  >
                    <span class="block text-sm font-medium text-ink">{{ row.name | localized }}</span>
                    <span class="block font-mono text-xs text-ink-secondary">{{ row.code }}</span>
                    @if (row.description) {
                      <span class="mt-1 block text-xs text-ink-secondary">{{ row.description }}</span>
                    }
                  </button>
                </li>
              } @empty {
                <li
                  class="rounded-lg border border-dashed border-edge p-6 text-center text-sm text-ink-secondary"
                >
                  {{ t('lis.letterhead.library.empty') }}
                </li>
              }
            </ul>

            @if (selected(); as row) {
              <!--
                Drawn over a SHORT sample report, so the header and the footer are
                seen together, where they print, with nothing to scroll between
                them. Held in view while the list beside it scrolls: a library of
                several letterheads is longer than the modal, and the preview of the
                one picked must not scroll away from it. Capped at the modal's own
                height, so a tall letterhead can still be read to its foot.
              -->
              <div class="min-w-0 self-start overflow-auto rounded-lg bg-panel-secondary p-3 lg:sticky lg:top-0 lg:max-h-[calc(100dvh_-_232px)]"
                data-letterhead-library-preview>
                <lab-report-sheet [report]="sample" [letterhead]="row.letterhead"></lab-report-sheet>
              </div>
            }
          </div>
        }

        <div modalFooter class="flex items-center justify-end gap-2">
          <sa-btn [disabled]="importing()" (clicked)="close()">{{ t('common.cancel') }}</sa-btn>
          <sa-btn
            variant="primary"
            color="success"
            icon="cloud-download"
            [disabled]="!selected()"
            [loading]="importing()"
            (clicked)="importSelected()"
          >
            {{ t('lis.letterhead.library.import') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class LetterheadLibraryModal {
  private readonly api = inject(ReportTemplatesApi);
  private readonly dialogRef = inject(DialogRef<LabLetterhead | null>);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly letterheads = signal<LetterheadLibraryItem[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly importing = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly selectedId = signal<ObjectId | null>(null);
  protected readonly selected = computed(
    () => this.letterheads().find((row) => row._id === this.selectedId()) ?? null,
  );

  /**
   * A made-up report — a library letterhead belongs to no laboratory yet — cut
   * to two one-line analyses. The whole sample (a blood count, a urine analysis)
   * put a page of results between the header and the footer, and it is the two
   * of them together that a letterhead is chosen by.
   */
  protected readonly sample = shortSample();

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.api
      .letterheadLibrary()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.letterheads.set(rows ?? []);
          this.selectedId.set(rows?.[0]?._id ?? null);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }

  protected close(): void {
    this.dialogRef.close(null);
  }

  protected importSelected(): void {
    const row = this.selected();
    if (!row || this.importing()) return;

    this.importing.set(true);
    this.error.set(null);
    this.api
      .importLetterhead(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (letterhead) => {
          this.importing.set(false);
          this.toaster.show({
            icon: 'circle-check',
            message: this.transloco.translate('lis.letterhead.library.done'),
            type: 'success',
          });
          this.dialogRef.close(letterhead);
        },
        error: (error: unknown) => {
          this.importing.set(false);
          this.error.set(
            error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
          );
        },
      });
  }
}
