import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { LangService, localize } from '@space/core-translate';
import { ConfirmService } from '@space/ui-modal';
import { Alert, Badge, Btn, Loading, SaControl, Selection, ToastService } from '@space/ui';
import { tap } from 'rxjs';

import { PERM } from '../../../core/permissions/perm-keys';
import { CatalogueApi } from '../data-access/catalogue.api';
import {
  criticalText,
  rangeText,
  ReferenceTakeSummary,
  ReferenceUpdate,
  ReferenceUpdateRow,
  searchKey,
} from '../data-access/reference-updates.models';

/** How many parameters are drawn at once; "show more" adds as many again. */
const PAGE = 30;

type Filter = 'groups' | 'all';

/**
 * Platform updates (`/catalogue/reference-updates`) — the reference intervals
 * the platform has corrected since this laboratory imported them.
 *
 * The import copies and never rewrites, so a PTT imported as ONE row for
 * everybody, whose words were the whole table of neonate, premature, child,
 * male and female ranges, keeps printing that table on every patient's report
 * after the platform split it into a row per age band. This is where the
 * laboratory sees its rows beside the platform's and takes them — one
 * parameter or a selection, never sight unseen.
 *
 * It opens on the parameters the platform splits by sex or age (`newGroups`):
 * those are what a patient sees on paper. The other differences — bounds,
 * words — may be the laboratory's own numbers, validated against its own
 * analyser, so they are shown, flagged, and left to its judgement. A
 * parameter reported in another unit cannot be taken; the platform's numbers
 * would be wrong in it.
 */
@Component({
  selector: 'app-reference-updates-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, DatePipe, Alert, Badge, Btn, Loading, SaControl, Selection],
  template: `
    <ng-container *transloco="let t">
      <div class="mx-auto flex max-w-5xl flex-col gap-4">
        <p class="text-sm leading-6 text-ink-secondary">{{ t('lis.referenceUpdates.intro') }}</p>

        @if (loading()) {
          <sa-loading classes="h-40"></sa-loading>
        } @else if (failed()) {
          <sa-alert color="error" icon="circle-warning" data-updates-failed>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span>{{ t('lis.referenceUpdates.loadFailed') }}</span>
              <sa-btn icon="reload" (clicked)="load()">{{ t('common.retry') }}</sa-btn>
            </div>
          </sa-alert>
        } @else if (!updates().length) {
          <div class="rounded-xl border border-edge bg-panel p-8 text-center text-sm text-ink-secondary" data-updates-none>
            {{ t('lis.referenceUpdates.none') }}
          </div>
        } @else {
          <!-- ----- which differences, and which parameter ----- -->
          <div class="flex flex-wrap items-end gap-3">
            <div class="flex flex-wrap gap-2">
              <sa-btn data-filter="groups" [variant]="filter() === 'groups' ? 'primary' : 'edge'"
                (clicked)="setFilter('groups')">
                {{ t('lis.referenceUpdates.filter.groups', { count: groupsCount() }) }}
              </sa-btn>
              <sa-btn data-filter="all" [variant]="filter() === 'all' ? 'primary' : 'edge'"
                (clicked)="setFilter('all')">
                {{ t('lis.referenceUpdates.filter.all', { count: updates().length }) }}
              </sa-btn>
            </div>
            <div class="min-w-56 flex-1">
              <sa-control icon="search" [label]="t('lis.referenceUpdates.search')" [ngModel]="search()"
                [ngModelOptions]="{ standalone: true }" (ngModelChange)="setSearch($event)"></sa-control>
            </div>
          </div>

          @if (canTake()) {
            <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-edge bg-panel px-4 py-3">
              <sa-selection type="checkbox" data-select-shown [checked]="allShownPicked()" (change)="toggleShown()">
                <span class="text-sm text-ink">{{ t('lis.referenceUpdates.selectShown') }}</span>
              </sa-selection>
              <sa-btn variant="primary" icon="cloud-download" data-take-selected [disabled]="!picked().size"
                (clicked)="take([...picked()])">
                {{ t('lis.referenceUpdates.takeSelected', { count: picked().size }) }}
              </sa-btn>
            </div>
          }

          @if (!shown().length) {
            <div class="rounded-xl border border-edge bg-panel p-6 text-center text-sm text-ink-secondary" data-updates-empty>
              {{ t('lis.referenceUpdates.noMatch') }}
            </div>
          }

          <!-- ----- one parameter: the lab's rows beside the platform's ----- -->
          @for (update of page(); track update.parameter) {
            <section class="rounded-xl border border-edge bg-panel p-4" data-reference-update>
              <header class="flex flex-wrap items-start justify-between gap-3">
                <div class="flex min-w-0 items-start gap-3">
                  @if (canTake() && update.sameUnit) {
                    <sa-selection type="checkbox" [checked]="picked().has(update.parameter)"
                      (change)="togglePicked(update.parameter)">
                      <span class="sr-only">{{ nameOf(update.name) }}</span>
                    </sa-selection>
                  }
                  <div class="min-w-0">
                    <h3 class="text-sm font-semibold text-ink">
                      {{ nameOf(update.name) }}
                      <span class="ms-1 font-mono text-[11px] font-normal text-ink-secondary">{{ update.code }}</span>
                    </h3>
                    <div class="mt-1 flex flex-wrap gap-1.5">
                      @if (update.newGroups) {
                        <sa-badge color="primary" [full_rounded]="true" data-badge="groups">
                          {{ t('lis.referenceUpdates.badge.groups') }}
                        </sa-badge>
                      }
                      @if (update.changedHere) {
                        <sa-badge color="warning" [full_rounded]="true" data-badge="changed-here">
                          {{ t('lis.referenceUpdates.badge.changedHere') }}
                        </sa-badge>
                      }
                      @if (update.validatedHere) {
                        <sa-badge color="success" [full_rounded]="true" data-badge="validated">
                          {{ t('lis.referenceUpdates.badge.validated') }}
                        </sa-badge>
                      }
                    </div>
                  </div>
                </div>
                @if (canTake()) {
                  @if (update.sameUnit) {
                    <sa-btn icon="cloud-download" data-take-one (clicked)="take([update.parameter])">
                      {{ t('lis.referenceUpdates.takeOne') }}
                    </sa-btn>
                  }
                }
              </header>

              @if (!update.sameUnit) {
                <sa-alert color="warning" classes="mt-3" data-unit-differs>
                  {{ t('lis.referenceUpdates.unitDiffers', { lab: update.unit || '—', platform: update.platformUnit || '—' }) }}
                </sa-alert>
              }

              <div class="mt-3 grid gap-3 md:grid-cols-2">
                @for (side of sides; track side) {
                  <div class="rounded-lg bg-panel-secondary p-3" [attr.data-side]="side">
                    <div class="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                      <h4 class="text-xs font-semibold text-ink">{{ t('lis.referenceUpdates.side.' + side) }}</h4>
                      @if (dateOf(update, side); as date) {
                        <span class="text-[11px] text-ink-secondary">
                          {{ t('lis.referenceUpdates.changedOn', { date: (date | date: 'yyyy-MM-dd') }) }}
                        </span>
                      }
                    </div>
                    @if (rowsOf(update, side).length) {
                      <ul class="flex flex-col gap-2">
                        @for (row of rowsOf(update, side); track $index) {
                          <li class="grid gap-0.5 text-xs" data-range-row>
                            <span class="font-medium text-ink-secondary">{{ nameOf(row.profile.name) || row.profile.code }}</span>
                            <span class="whitespace-pre-line leading-5 text-ink">{{ rangeOf(row) || '—' }}</span>
                            @if (criticalOf(row); as critical) {
                              <span class="text-[11px] text-error-500">{{ t('lis.referenceUpdates.critical', { limits: critical }) }}</span>
                            }
                          </li>
                        }
                      </ul>
                    } @else {
                      <p class="text-xs text-ink-secondary">{{ t('lis.referenceUpdates.noRows') }}</p>
                    }
                  </div>
                }
              </div>
            </section>
          }

          @if (shown().length > page().length) {
            <div class="flex justify-center">
              <sa-btn data-show-more (clicked)="limit.set(limit() + pageSize)">
                {{ t('lis.referenceUpdates.showMore', { shown: page().length, total: shown().length }) }}
              </sa-btn>
            </div>
          }
        }
      </div>
    </ng-container>
  `,
})
export class ReferenceUpdatesPage {
  private readonly api = inject(CatalogueApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly lang = inject(LangService);
  private readonly permissions = inject(PermissionsService);

  protected readonly sides = ['lab', 'platform'] as const;
  protected readonly pageSize = PAGE;

  protected readonly updates = signal<ReferenceUpdate[]>([]);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);

  protected readonly filter = signal<Filter>('groups');
  protected readonly search = signal('');
  protected readonly limit = signal(PAGE);
  protected readonly picked = signal<ReadonlySet<string>>(new Set());

  /** Taking rewrites the catalogue: the import's grant, not the list's. */
  protected readonly canTake = computed(() => this.permissions.has(PERM.catalogueImport));

  protected readonly groupsCount = computed(() => this.updates().filter((u) => u.newGroups).length);

  protected readonly shown = computed(() => {
    const query = searchKey(this.search());
    return this.updates().filter(
      (update) =>
        (this.filter() === 'all' || update.newGroups) &&
        (!query ||
          searchKey(`${update.code} ${localize(update.name as never, 'ar')} ${localize(update.name as never, 'en')}`).includes(query)),
    );
  });

  protected readonly page = computed(() => this.shown().slice(0, this.limit()));

  private readonly takeableShown = computed(() =>
    this.shown()
      .filter((update) => update.sameUnit)
      .map((update) => update.parameter),
  );

  protected readonly allShownPicked = computed(() => {
    const ids = this.takeableShown();
    return ids.length > 0 && ids.every((id) => this.picked().has(id));
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.api
      .referenceUpdates()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updates) => {
          const list = updates ?? [];
          this.updates.set(list);
          // Open on what patients see — unless there is none of it.
          if (!list.some((update) => update.newGroups)) this.filter.set('all');
          const still = new Set(list.map((update) => update.parameter));
          this.picked.set(new Set([...this.picked()].filter((id) => still.has(id))));
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  protected setFilter(filter: Filter): void {
    this.filter.set(filter);
    this.limit.set(PAGE);
  }

  protected setSearch(value: string | null): void {
    this.search.set(value ?? '');
    this.limit.set(PAGE);
  }

  protected togglePicked(id: string): void {
    const next = new Set(this.picked());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.picked.set(next);
  }

  /** Every takeable parameter the filter and the search show, not only the drawn page. */
  protected toggleShown(): void {
    const ids = this.takeableShown();
    const next = new Set(this.picked());
    if (this.allShownPicked()) ids.forEach((id) => next.delete(id));
    else ids.forEach((id) => next.add(id));
    this.picked.set(next);
  }

  protected take(ids: string[]): void {
    if (!ids.length) return;
    let summary: ReferenceTakeSummary | null = null;
    void this.confirm
      .ask({
        titleKey: 'lis.referenceUpdates.confirmTitle',
        messageKey: 'lis.referenceUpdates.confirmMessage',
        confirmKey: 'lis.referenceUpdates.confirm',
        color: 'primary',
        icon: 'cloud-download',
        action: () => this.api.takeReferences(ids).pipe(tap((result) => (summary = result))),
      })
      .then((ok) => {
        if (!ok) return;
        const updated = (summary as ReferenceTakeSummary | null)?.updated ?? 0;
        this.toaster.show({
          icon: 'circle-check',
          type: 'success',
          header: this.transloco.translate('lis.referenceUpdates.takenTitle'),
          message: this.transloco.translate('lis.referenceUpdates.taken', { count: updated }),
        });
        const next = new Set(this.picked());
        ids.forEach((id) => next.delete(id));
        this.picked.set(next);
        this.load();
      });
  }

  protected rowsOf(update: ReferenceUpdate, side: 'lab' | 'platform'): ReferenceUpdateRow[] {
    return side === 'lab' ? update.lab : update.platform;
  }

  protected dateOf(update: ReferenceUpdate, side: 'lab' | 'platform'): string | undefined {
    return side === 'lab' ? update.labChangedAt : update.platformChangedAt;
  }

  protected nameOf(value: unknown): string {
    return localize(value as never, this.lang.lang() as 'ar' | 'en');
  }

  protected rangeOf(row: ReferenceUpdateRow): string {
    return rangeText(row);
  }

  protected criticalOf(row: ReferenceUpdateRow): string {
    return criticalText(row);
  }
}
