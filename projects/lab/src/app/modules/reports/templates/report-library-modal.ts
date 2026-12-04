import { DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { LocalizedPipe } from '@space/core-translate';
import { ReportSheet, completeTemplate, sampleReport } from '@lab-shared/reports';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Loading, Selection, ToastService } from '@space/ui';

import { ObjectId } from '../../../core/models/lis.models';
import { ReportTemplatesApi } from '../data-access/reports.api';
import { ReportDesignLibraryItem, ReportTemplateRow } from '../data-access/reports.models';
import { PlatformLibraryRefresh } from '../../test-catalog/platform-library/platform-library-refresh';

/**
 * The platform's ready report designs, and importing one.
 *
 * Importing makes a NEW template of the lab's own from the design's body, page
 * and print settings — the lab then edits it like any other, and later changes
 * to the design never reach it. The design's letterhead is a separate choice,
 * off by default: the letterhead is shared by every template, so taking one
 * design must not silently change how all the lab's other reports look.
 *
 * Closes with the new template, which the list opens in the designer.
 */
@Component({
  selector: 'app-report-library-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslocoDirective, ModalShell, Btn, Badge, Alert, Loading, Selection, LocalizedPipe, ReportSheet, PlatformLibraryRefresh],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.reportTemplates.library.title')" size="xl" variant="top" [busy]="importing()">
        @if (loading()) {
          <sa-loading classes="h-40"></sa-loading>
        } @else if (loadFailed()) {
          <div class="flex flex-col items-start gap-2">
            <sa-alert color="error">{{ t('lis.reportTemplates.library.loadFailed') }}</sa-alert>
            <sa-btn icon="reload" (clicked)="load()">{{ t('common.retry') }}</sa-btn>
          </div>
        } @else {
          <p class="mb-3 text-xs text-ink-secondary">{{ t('lis.reportTemplates.library.hint') }}</p>
          <!-- A laboratory's own server: the platform's designs arrive by taking its library (nothing in the cloud). -->
          <app-platform-library-refresh class="mb-3 block" (updated)="load()" />


          @if (error(); as message) {
            <sa-alert color="error" class="mb-3 block">{{ message }}</sa-alert>
          }

          <div class="grid gap-4 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
            <ul class="grid content-start gap-2">
              @for (design of designs(); track design._id) {
                <li>
                  <button
                    type="button"
                    class="w-full rounded-lg border p-3 text-start hover:bg-panel-hover"
                    [class.border-primary-500]="design._id === selectedId()"
                    [class.border-edge]="design._id !== selectedId()"
                    (click)="selectedId.set(design._id)"
                  >
                    <span class="block text-sm font-medium text-ink">{{ design.name | localized }}</span>
                    <span class="block font-mono text-xs text-ink-secondary">{{ design.code }}</span>
                    @if (design.description) {
                      <span class="mt-1 block text-xs text-ink-secondary">{{ design.description }}</span>
                    }
                    @if (design.importedCount) {
                      <sa-badge color="neutral" class="mt-2 inline-block">
                        {{ t('lis.reportTemplates.library.imported', { count: design.importedCount }) }}
                      </sa-badge>
                    }
                  </button>
                </li>
              } @empty {
                <li class="rounded-lg border border-dashed border-edge p-6 text-center text-sm text-ink-secondary">
                  {{ t('lis.reportTemplates.library.empty') }}
                </li>
              }
            </ul>

            @if (selected(); as design) {
              <!--
                Held in view while the list beside it scrolls, as the letterhead
                library's is (the owner, 2026-11-30): a library of several designs is
                longer than the modal, and the preview — and the two switches under it —
                must not scroll away from the one picked. Drawn over a SHORT report (a
                blood count and one more analysis), so the whole page, header to footer,
                is seen with nothing to scroll; capped at the modal's height all the same.
              -->
              <div class="grid min-w-0 content-start gap-3 self-start lg:sticky lg:top-0" data-report-library-preview>
                <div class="overflow-auto rounded-lg bg-panel-secondary p-3 lg:max-h-[calc(100dvh_-_380px)]">
                  <lab-report-sheet [report]="sample" [chrome]="selectedLook()" [letterhead]="design.letterhead"></lab-report-sheet>
                </div>
                <div class="grid gap-3 rounded-lg border border-edge p-3">
                  <sa-selection type="switch" [ngModel]="applyLetterhead()" (ngModelChange)="applyLetterhead.set($event)">
                    {{ t('lis.reportTemplates.library.applyLetterhead') }}
                    <span selection-helper class="block text-xs font-normal text-ink-secondary">
                      {{ t('lis.reportTemplates.library.applyLetterheadHint') }}
                    </span>
                  </sa-selection>
                  <sa-selection type="switch" [ngModel]="makeDefault()" (ngModelChange)="makeDefault.set($event)">
                    {{ t('lis.reportTemplates.library.makeDefault') }}
                  </sa-selection>
                </div>
              </div>
            }
          </div>
        }

        <div modalFooter class="flex items-center justify-end gap-2">
          <sa-btn [disabled]="importing()" (clicked)="close()">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" color="success" icon="cloud-download" [disabled]="!selected()"
            [loading]="importing()" (clicked)="importSelected()">
            {{ t('lis.reportTemplates.library.import') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class ReportLibraryModal {
  private readonly api = inject(ReportTemplatesApi);
  private readonly dialogRef = inject(DialogRef<ReportTemplateRow | null>);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly designs = signal<ReportDesignLibraryItem[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly importing = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly selectedId = signal<ObjectId | null>(null);
  protected readonly makeDefault = signal(false);
  protected readonly applyLetterhead = signal(false);

  protected readonly selected = computed(
    () => this.designs().find((design) => design._id === this.selectedId()) ?? null,
  );
  protected readonly selectedLook = computed(() => completeTemplate(this.selected()));
  /**
   * A made-up report cut to its blood count and one more analysis: a table, a
   * flag, a comment and a second category — what a design styles — with the
   * header and the footer on screen together. The whole sample was a page of
   * results to scroll through inside the preview.
   */
  protected readonly sample = (() => {
    const sample = sampleReport();
    return { ...sample, tests: sample.tests.slice(0, 2) };
  })();

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.api
      .library()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (designs) => {
          this.designs.set(designs ?? []);
          this.selectedId.set(designs?.[0]?._id ?? null);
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
    const design = this.selected();
    if (!design || this.importing()) return;

    this.importing.set(true);
    this.error.set(null);
    this.api
      .importDesign(design._id, { isDefault: this.makeDefault(), applyLetterhead: this.applyLetterhead() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          this.importing.set(false);
          this.toaster.show({
            icon: 'circle-check',
            message: this.transloco.translate('lis.reportTemplates.library.done'),
            type: 'success',
          });
          this.dialogRef.close(row);
        },
        error: (error: unknown) => {
          this.importing.set(false);
          this.error.set(error instanceof ApiError ? error.message : this.transloco.translate('common.error'));
        },
      });
  }
}
