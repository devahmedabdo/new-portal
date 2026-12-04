import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  canImport,
  hasDrift,
  importPayload,
  outstandingTests,
  summaryLines,
} from '@lab-shared/catalogue';
import { LocalizedPipe } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Loading, Selection, ToastService } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/admin.models';
import { TenantCatalogueApi } from '../../catalogue-templates/data-access/catalogue-templates.api';
import {
  CatalogueImportSummary,
  CatalogueStatus,
} from '../../catalogue-templates/data-access/catalogue-templates.models';

export interface TenantCatalogueData {
  tenantId: ObjectId;
  tenantName: LocalizedText;
}

/**
 * Push the platform catalogue into one laboratory.
 *
 * The same screen a laboratory uses to pull it in from its own side
 * (the dashboard's `CatalogueImportModal`), and the same rules — both call
 * `@lab-shared/catalogue` for what can be imported, the request body, the
 * summary lines and drift.
 *
 * The import COPIES. Everything a lab takes is its own outright — it can rename
 * it, reprice it, retire it, narrow its intervals — and re-importing never
 * reverts an edit, because the import is additive and skips what the lab already
 * has. That is what makes this button safe to leave enabled permanently —
 * unless the operator switches on the PLATFORM'S VERSION (2026-12-03): then the
 * selected tests the lab has take the platform's data and their readings'
 * definitions, never their code, price or reference ranges (backed up first).
 *
 * Selection is by CATEGORY rather than by test: a lab picks disciplines, not 180
 * individual ids.
 *
 * An imported reference interval arrives `isValidated: false`. It flags results
 * normally; clearing the flag is the lab's job, not the operator's.
 */
@Component({
  selector: 'app-tenant-catalogue-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, Btn, Badge, Alert, Loading, Selection, LocalizedPipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell
        [title]="t('portal.catalogue.import.title') + ' — ' + (data.tenantName | localized)"
        size="lg"
        variant="top"
      >
        <div class="grid gap-4">
          @if (loading()) {
            <sa-loading classes="h-40"></sa-loading>
          } @else if (loadFailed()) {
            <div class="flex flex-col items-start gap-2">
              <sa-alert color="error">{{ t('portal.catalogue.import.loadFailed') }}</sa-alert>
              <sa-btn icon="reload" (clicked)="load()">{{ t('common.retry') }}</sa-btn>
            </div>
          } @else if (summary(); as result) {
            <!-- ----- what the import actually wrote ------------------------ -->
            <sa-alert color="success">{{ t('portal.catalogue.import.done') }}</sa-alert>

            <dl class="grid grid-cols-2 gap-3 sm:grid-cols-3">
              @for (line of lines(result); track line.key) {
                <div class="rounded-lg bg-panel-secondary p-3">
                  <dt class="text-xs text-ink-secondary">
                    {{ t('portal.catalogue.import.counts.' + line.key) }}
                  </dt>
                  <dd class="text-sm text-ink">
                    <span class="text-lg font-semibold">{{ line.created }}</span>
                    <!-- "skipped" is simply what the lab already had. -->
                    <span class="ms-2 text-xs text-ink-secondary">
                      {{ t('portal.catalogue.import.skipped', { count: line.skipped }) }}
                    </span>
                  </dd>
                </div>
              }
              <div class="rounded-lg bg-panel-secondary p-3">
                <dt class="text-xs text-ink-secondary">
                  {{ t('portal.catalogue.import.counts.priced') }}
                </dt>
                <dd class="text-lg font-semibold text-ink">{{ result.priced }}</dd>
              </div>
            </dl>

            @if (drift(result)) {
              <!--
                Drift the import deliberately does NOT fix: the laboratory owns
                its copy and may have validated it. Worth telling the operator.
              -->
              <sa-alert color="warning">
                <dl class="mb-1 flex flex-wrap gap-x-6 gap-y-1">
                  @if (result.outdated) {
                    <div>
                      <dt class="inline text-xs">{{ t('portal.catalogue.import.counts.outdated') }}:</dt>
                      <dd class="ms-1 inline font-semibold">{{ result.outdated }}</dd>
                    </div>
                  }
                  @if (result.deprecated) {
                    <div>
                      <dt class="inline text-xs">{{ t('portal.catalogue.import.counts.deprecated') }}:</dt>
                      <dd class="ms-1 inline font-semibold">{{ result.deprecated }}</dd>
                    </div>
                  }
                </dl>
                <p class="text-xs">{{ t('portal.catalogue.import.driftHint') }}</p>
              </sa-alert>
            }

            <!--
              Imported intervals arrive unvalidated. Only the laboratory can
              clear that flag, against its own analyser and method.
            -->
            @if (result.platform; as taken) {
              <!-- What the platform's version rewrote; the ranges stay the laboratory's. -->
              <sa-alert color="success" data-platform-taken>
                <p>{{ t('portal.catalogue.import.platformDone', { tests: taken.tests, parameters: taken.parameters }) }}</p>
                <p class="mt-1 text-xs">{{ t('portal.catalogue.import.platformRanges') }}</p>
              </sa-alert>
            }

            <sa-alert color="warning">{{ t('portal.catalogue.import.validationNote') }}</sa-alert>
          } @else if (status(); as state) {
            <!-- ----- how much of the template this lab is missing ---------- -->
            <div class="flex flex-wrap items-center gap-3">
              <sa-badge color="primary">
                {{
                  t('portal.catalogue.import.progress', {
                    imported: state.totals.imported,
                    total: state.totals.tests
                  })
                }}
              </sa-badge>
              @if (outstandingCount() === 0) {
                <sa-badge color="success">{{ t('portal.catalogue.import.upToDate') }}</sa-badge>
              }
            </div>

            @if (!takePlatform()) {
              <p class="text-xs text-ink-secondary">{{ t('portal.catalogue.import.hint') }}</p>
            }

            <div class="rounded-lg border border-edge p-3">
              <sa-selection type="checkbox" [checked]="importAll()" (change)="toggleAll()">
                <span class="text-sm text-ink">{{ t('portal.catalogue.import.all') }}</span>
              </sa-selection>
            </div>

            @if (!importAll()) {
              <div class="flex flex-col gap-2">
                @for (category of state.categories; track category._id) {
                  <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-edge p-3">
                    <sa-selection type="checkbox" [checked]="isPicked(category._id)"
                      (change)="togglePicked(category._id)">
                      <span class="text-sm text-ink">{{ category.name | localized }}</span>
                      <span class="ms-2 font-mono text-[10px] text-ink-secondary">
                        {{ category.code }}
                      </span>
                    </sa-selection>

                    <sa-badge [color]="category.imported >= category.tests ? 'success' : 'neutral'">
                      {{
                        t('portal.catalogue.import.progress', {
                          imported: category.imported,
                          total: category.tests
                        })
                      }}
                    </sa-badge>
                  </div>
                }
              </div>
            }

            <!-- Off by default: the import is additive unless asked for the platform's version. -->
            <div class="rounded-lg border border-edge p-3" data-take-platform>
              <sa-selection type="switch" [checked]="takePlatform()" (change)="takePlatform.set(!takePlatform())">
                <span class="text-sm text-ink">{{ t('portal.catalogue.import.takePlatform') }}</span>
              </sa-selection>
              <p class="mt-1 text-xs text-ink-secondary">{{ t('portal.catalogue.import.takePlatformHint') }}</p>
            </div>

            <div class="rounded-lg border border-edge p-3">
              <sa-selection type="switch" [checked]="addToPriceList()"
                (change)="addToPriceList.set(!addToPriceList())">
                <span class="text-sm text-ink">{{ t('portal.catalogue.import.addToPriceList') }}</span>
              </sa-selection>
              <p class="mt-1 text-xs text-ink-secondary">
                {{ t('portal.catalogue.import.addToPriceListHint') }}
              </p>
            </div>

            @if (!ready()) {
              <sa-alert color="neutral">{{ t('portal.catalogue.import.pickSomething') }}</sa-alert>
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
              {{ t('portal.catalogue.import.action') }}
            </sa-btn>
          }
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class TenantCatalogueModal {
  protected readonly data = inject<TenantCatalogueData>(DIALOG_DATA);

  private readonly api = inject(TenantCatalogueApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly status = signal<CatalogueStatus | null>(null);
  protected readonly summary = signal<CatalogueImportSummary | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly importing = signal(false);

  /** Whole template, or hand-picked disciplines. */
  protected readonly importAll = signal(true);
  protected readonly picked = signal<ReadonlySet<ObjectId>>(new Set());
  /** Server default is true — imported tests land on the lab's default list. */
  protected readonly addToPriceList = signal(true);
  /** The tests the lab already has: left alone (off), or given the platform's version. */
  protected readonly takePlatform = signal(false);

  // The shared rules (`@lab-shared/catalogue`), the same the dashboard uses.
  protected readonly outstandingCount = computed(() => outstandingTests(this.status()));
  protected readonly ready = computed(() =>
    canImport({ all: this.importAll(), categories: [...this.picked()] }),
  );
  protected readonly lines = summaryLines;
  protected readonly drift = hasDrift;

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadFailed.set(false);

    this.api
      .status(this.data.tenantId)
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
    // A truthy result tells the page behind that the lab's catalogue moved.
    this.dialogRef.close(!!this.summary());
  }

  protected toggleAll(): void {
    this.importAll.set(!this.importAll());
  }

  protected isPicked(id: ObjectId): boolean {
    return this.picked().has(id);
  }

  protected togglePicked(id: ObjectId): void {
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
        this.data.tenantId,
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
            message: this.transloco.translate('portal.catalogue.import.done'),
            type: 'success',
          });
        },
        error: () => this.importing.set(false),
      });
  }
}
