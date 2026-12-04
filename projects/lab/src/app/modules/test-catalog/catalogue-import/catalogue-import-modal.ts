import { DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  canImport,
  CatalogueImportSummary,
  CatalogueStatus,
  hasDrift,
  importPayload,
  outstandingTests,
  summaryLines,
} from '@lab-shared/catalogue';
import { LocalizedPipe } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Loading, Selection, ToastService } from '@space/ui';

import { CatalogueApi } from '../data-access/catalogue.api';
import { PlatformLibraryRefresh } from '../platform-library/platform-library-refresh';

/**
 * Pull the platform catalogue into this laboratory.
 *
 * The same screen the portal operator uses to push it in, from the lab's side,
 * following the same rules (`@lab-shared/catalogue`): pick disciplines or
 * everything, optionally price the imported tests, and see what was written.
 *
 * The import COPIES and is additive. Tests, parameters and intervals this lab
 * already has are skipped, never overwritten — including ones it has renamed,
 * repriced or narrowed — so running it again is always safe. Where the platform
 * has since changed or retired something the lab holds, the result says so and
 * leaves the lab's copy alone.
 *
 * Unless the person asks for the PLATFORM'S VERSION (2026-12-03, a switch, off
 * by default): then the selected tests the lab has take the platform's data —
 * description, method, tubes and the rest, and their readings' definitions —
 * never their code, price or reference ranges; the ranges that differ are then
 * on *Platform updates*. The server backs the rows up first.
 *
 * Imported reference intervals arrive unvalidated. They flag results normally;
 * confirming them against this lab's own analyser and method is the lab's job,
 * on the parameter's reference values.
 */
@Component({
  selector: 'app-catalogue-import-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, Btn, Badge, Alert, Loading, Selection, LocalizedPipe, PlatformLibraryRefresh],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.catalogueImport.title')" size="lg" variant="top">
        <div class="grid gap-4">
          <!-- A laboratory's own server: analyses the platform added since arrive by taking its library. -->
          <app-platform-library-refresh (updated)="load()" />
          @if (loading()) {
            <sa-loading classes="h-40"></sa-loading>
          } @else if (loadFailed()) {
            <div class="flex flex-col items-start gap-2">
              <sa-alert color="error">{{ t('lis.catalogueImport.loadFailed') }}</sa-alert>
              <sa-btn icon="reload" (clicked)="load()">{{ t('common.retry') }}</sa-btn>
            </div>
          } @else if (summary(); as result) {
            <!-- ----- what the import actually wrote ----- -->
            <sa-alert color="success">{{ t('lis.catalogueImport.done') }}</sa-alert>

            <dl class="grid grid-cols-2 gap-3 sm:grid-cols-3">
              @for (line of lines(result); track line.key) {
                <div class="rounded-lg bg-panel-secondary p-3">
                  <dt class="text-xs text-ink-secondary">{{ t('lis.catalogueImport.counts.' + line.key) }}</dt>
                  <dd class="text-sm text-ink">
                    <span class="text-lg font-semibold">{{ line.created }}</span>
                    <!-- "skipped" is simply what the lab already had. -->
                    <span class="ms-2 text-xs text-ink-secondary">
                      {{ t('lis.catalogueImport.skipped', { count: line.skipped }) }}
                    </span>
                  </dd>
                </div>
              }
              <div class="rounded-lg bg-panel-secondary p-3">
                <dt class="text-xs text-ink-secondary">{{ t('lis.catalogueImport.counts.priced') }}</dt>
                <dd class="text-lg font-semibold text-ink">{{ result.priced }}</dd>
              </div>
            </dl>

            @if (drift(result)) {
              <!-- Changes the import deliberately does not apply: this lab owns its copy. -->
              <sa-alert color="warning">
                <dl class="mb-1 flex flex-wrap gap-x-6 gap-y-1">
                  @if (result.outdated) {
                    <div>
                      <dt class="inline text-xs">{{ t('lis.catalogueImport.counts.outdated') }}:</dt>
                      <dd class="ms-1 inline font-semibold">{{ result.outdated }}</dd>
                    </div>
                  }
                  @if (result.deprecated) {
                    <div>
                      <dt class="inline text-xs">{{ t('lis.catalogueImport.counts.deprecated') }}:</dt>
                      <dd class="ms-1 inline font-semibold">{{ result.deprecated }}</dd>
                    </div>
                  }
                </dl>
                <p class="text-xs">{{ t('lis.catalogueImport.driftHint') }}</p>
                @if (result.outdated) {
                  <!-- Where the platform's corrections to what the lab holds can be taken. -->
                  <sa-btn classes="mt-2" icon="cloud-download" data-review-updates (clicked)="reviewUpdates()">
                    {{ t('lis.catalogueImport.reviewUpdates') }}
                  </sa-btn>
                }
              </sa-alert>
            }

            @if (result.platform; as taken) {
              <!-- What the platform's version rewrote; the ranges were left for Platform updates. -->
              <sa-alert color="success" data-platform-taken>
                <p>{{ t('lis.catalogueImport.platformDone', { tests: taken.tests, parameters: taken.parameters }) }}</p>
                <p class="mt-1 text-xs">{{ t('lis.catalogueImport.platformRanges') }}</p>
                <sa-btn classes="mt-2" icon="cloud-download" (clicked)="reviewUpdates()">
                  {{ t('lis.catalogueImport.reviewUpdates') }}
                </sa-btn>
              </sa-alert>
            }

            <sa-alert color="warning">{{ t('lis.catalogueImport.validationNote') }}</sa-alert>
          } @else if (status(); as state) {
            <!-- ----- how much of the catalogue this lab is missing ----- -->
            <div class="flex flex-wrap items-center gap-3">
              <sa-badge color="primary">
                {{ t('lis.catalogueImport.progress', { imported: state.totals.imported, total: state.totals.tests }) }}
              </sa-badge>
              @if (outstandingCount() === 0) {
                <sa-badge color="success">{{ t('lis.catalogueImport.upToDate') }}</sa-badge>
              }
            </div>

            @if (!takePlatform()) {
              <p class="text-xs text-ink-secondary">{{ t('lis.catalogueImport.hint') }}</p>
            }

            <div class="rounded-lg border border-edge p-3">
              <sa-selection type="checkbox" [checked]="importAll()" (change)="importAll.set(!importAll())">
                <span class="text-sm text-ink">{{ t('lis.catalogueImport.all') }}</span>
              </sa-selection>
            </div>

            @if (!importAll()) {
              <div class="flex flex-col gap-2">
                @for (category of state.categories; track category._id) {
                  <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-edge p-3">
                    <sa-selection type="checkbox" [checked]="isPicked(category._id)"
                      (change)="togglePicked(category._id)">
                      <span class="text-sm text-ink">{{ category.name | localized }}</span>
                      <span class="ms-2 font-mono text-[10px] text-ink-secondary">{{ category.code }}</span>
                    </sa-selection>
                    <sa-badge [color]="category.imported >= category.tests ? 'success' : 'neutral'">
                      {{ t('lis.catalogueImport.progress', { imported: category.imported, total: category.tests }) }}
                    </sa-badge>
                  </div>
                }
              </div>
            }

            <!-- Off by default: the import is additive unless asked for the platform's version. -->
            <div class="rounded-lg border border-edge p-3" data-take-platform>
              <sa-selection type="switch" [checked]="takePlatform()" (change)="takePlatform.set(!takePlatform())">
                <span class="text-sm text-ink">{{ t('lis.catalogueImport.takePlatform') }}</span>
              </sa-selection>
              <p class="mt-1 text-xs text-ink-secondary">{{ t('lis.catalogueImport.takePlatformHint') }}</p>
            </div>

            <div class="rounded-lg border border-edge p-3">
              <sa-selection type="switch" [checked]="addToPriceList()"
                (change)="addToPriceList.set(!addToPriceList())">
                <span class="text-sm text-ink">{{ t('lis.catalogueImport.addToPriceList') }}</span>
              </sa-selection>
              <p class="mt-1 text-xs text-ink-secondary">{{ t('lis.catalogueImport.addToPriceListHint') }}</p>
            </div>

            @if (!ready()) {
              <sa-alert color="neutral">{{ t('lis.catalogueImport.pickSomething') }}</sa-alert>
            }
          }
        </div>

        <div modalFooter class="flex items-center justify-end gap-2">
          @if (summary()) {
            <sa-btn variant="primary" color="success" (clicked)="close()">{{ t('common.back') }}</sa-btn>
          } @else {
            <sa-btn (clicked)="close()">{{ t('common.cancel') }}</sa-btn>
            <sa-btn variant="primary" color="success" icon="cloud-download" [disabled]="!ready()"
              [loading]="importing()" (clicked)="runImport()">
              {{ t('lis.catalogueImport.action') }}
            </sa-btn>
          }
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class CatalogueImportModal {
  private readonly api = inject(CatalogueApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);

  protected readonly status = signal<CatalogueStatus | null>(null);
  protected readonly summary = signal<CatalogueImportSummary | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly importing = signal(false);

  protected readonly importAll = signal(true);
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly addToPriceList = signal(true);
  /** The tests this lab already has: left alone (off), or given the platform's version. */
  protected readonly takePlatform = signal(false);

  protected readonly outstandingCount = computed(() => outstandingTests(this.status()));
  protected readonly ready = computed(() =>
    canImport({ all: this.importAll(), categories: [...this.picked()] }),
  );

  // The shared rules, exposed to the template.
  protected readonly lines = summaryLines;
  protected readonly drift = hasDrift;

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.api
      .available()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (status) => {
          this.status.set(status);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }

  protected close(): void {
    // Truthy when something was imported, so the list behind refreshes.
    this.dialogRef.close(!!this.summary());
  }

  /** The import leaves the lab's copies alone; the Platform updates screen is where they are taken. */
  protected reviewUpdates(): void {
    this.close();
    void this.router.navigate(['/catalogue/reference-updates']);
  }

  protected isPicked(id: string): boolean {
    return this.picked().has(id);
  }

  protected togglePicked(id: string): void {
    const next = new Set(this.picked());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.picked.set(next);
  }

  protected runImport(): void {
    if (!this.ready()) return;
    this.importing.set(true);
    this.api
      .import(
        importPayload({
          all: this.importAll(),
          categories: [...this.picked()],
          addToPriceList: this.addToPriceList(),
          takePlatform: this.takePlatform(),
        }),
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (summary) => {
          this.importing.set(false);
          this.summary.set(summary);
          this.toaster.show({
            icon: 'cloud-download',
            message: this.transloco.translate('lis.catalogueImport.done'),
            type: 'success',
          });
        },
        error: () => this.importing.set(false),
      });
  }
}
