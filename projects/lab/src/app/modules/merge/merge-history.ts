import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Badge, Btn } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';
import { ModalService, ModalShell, provideModal } from '@space/ui-modal';

import { MergeApi } from './data-access/merge.api';
import { HOLDS_ORDER, MergeHistoryRow, MergeKind } from './data-access/merge.models';
import { MERGE_DONE, MERGE_KIND } from './merge-kind';

/** The fields a merged record's snapshot shows, per kind: [field, label key]. */
const SNAPSHOT_FIELDS: Record<MergeKind, readonly (readonly [string, string])[]> = {
  patients: [
    ['code', 'lis.patients.fields.code'],
    ['name', 'lis.patients.fields.name'],
    ['gender', 'lis.patients.fields.gender'],
    ['dateOfBirth', 'lis.patients.fields.dateOfBirth'],
    ['phone', 'lis.patients.fields.phone'],
    ['nationalId', 'lis.patients.fields.nationalId'],
    ['bloodGroup', 'lis.patients.fields.bloodGroup'],
    ['insuranceCardNumber', 'lis.patients.fields.insuranceCardNumber'],
    ['notes', 'lis.patients.fields.notes'],
  ],
  doctors: [
    ['name', 'lis.doctors.fields.name'],
    ['specialty', 'lis.doctors.fields.specialty'],
    ['phone', 'lis.doctors.fields.phone'],
    ['commissionRate', 'lis.doctors.commission.column'],
    ['notes', 'lis.doctors.fields.notes'],
  ],
};

/** A snapshot field as it reads: dates as days, a sex translated, nothing as a dash. */
function shown(field: string, value: unknown, t: (key: string) => string): string {
  if (value == null || value === '') return '—';
  if (field === 'gender') return t(`lis.gender.${value}`);
  if (field === 'dateOfBirth') return String(value).slice(0, 10);
  if (field === 'commissionRate') return Number(value) > 0 ? `${value}%` : t('lis.doctors.commission.off');
  return String(value);
}

interface HistoryDetailData {
  kind: MergeKind;
  row: MergeHistoryRow;
}

/**
 * One past merge: every record folded away exactly as it was, and what the
 * record kept read before — what a person needs to put a visit back by hand.
 */
@Component({
  selector: 'app-merge-history-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, ModalShell, Btn],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell size="lg" variant="top" [title]="t('lis.merge.historyDetail', { kept: keptLabel })" data-merge-history-detail>
        <div class="grid gap-4 text-sm">
          <p class="text-ink-secondary">{{ row.createdAt | date: 'yyyy-MM-dd HH:mm' }}</p>

          @if (changed.length) {
            <section>
              <h3 class="mb-1 font-semibold text-ink">{{ t('lis.merge.historyBefore') }}</h3>
              @for (entry of changed; track entry[0]) {
                <div>{{ t(labelOf(entry[0])) }}: <span class="text-ink-secondary">{{ show(entry[0], entry[1], t) }}</span></div>
              }
            </section>
          }

          @for (merged of row.merged; track merged._id) {
            <section class="rounded-lg border border-edge p-3">
              <h3 class="mb-2 font-semibold text-ink">{{ merged.code ? merged.code + ' · ' : '' }}{{ merged.name }}</h3>
              <dl class="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                @for (field of fields; track field[0]) {
                  <div class="flex gap-2">
                    <dt class="text-ink-secondary">{{ t(field[1]) }}:</dt>
                    <dd class="whitespace-pre-line text-ink">{{ show(field[0], merged.snapshot[field[0]], t) }}</dd>
                  </div>
                }
              </dl>
            </section>
          }
        </div>
        <div modalFooter class="flex w-full justify-end">
          <sa-btn (clicked)="ref.close()">{{ t('lis.merge.close') }}</sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class MergeHistoryModal {
  private readonly data = inject<HistoryDetailData>(DIALOG_DATA);
  protected readonly ref = inject(DialogRef);
  protected readonly row = this.data.row;
  protected readonly fields = SNAPSHOT_FIELDS[this.data.kind];
  protected readonly changed = Object.entries(this.row.before ?? {}).filter(([field]) => field !== 'nameKey');
  protected readonly keptLabel = this.row.kept.code ? `${this.row.kept.code} · ${this.row.kept.name}` : this.row.kept.name;
  protected readonly show = shown;

  protected labelOf(field: string): string {
    if (field === 'commissionEnabled') return 'lis.doctors.commission.column';
    if (field === 'insuranceCompany') return 'lis.patients.fields.insuranceCompany';
    return this.fields.find(([key]) => key === field)?.[1] ?? field;
  }
}

/** The laboratory's past merges of one kind, newest first (`GET /merge/<kind>/history`). */
@Component({
  selector: 'app-merge-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, LocalizedPipe, DataTable, Toolbar, Badge],
  template: `
    <ng-container *transloco="let t">
      <app-data-table [stickyHeader]="true" (rowClick)="open($event)" data-merge-history>
        <app-toolbar></app-toolbar>
        <ng-template #rowTpl let-row>
          <td class="whitespace-nowrap text-xs text-ink-secondary">{{ row.createdAt | date: 'yyyy-MM-dd HH:mm' }}</td>
          <td class="font-medium text-ink">{{ row.kept.code ? row.kept.code + ' · ' : '' }}{{ row.kept.name }}</td>
          
          <td class="text-xs text-ink-secondary">
            @for (collection of holdsOrder; track collection) {
              @if (row.moved[collection]) {
                <span class="me-2 inline-block">{{ t('lis.merge.holds.' + collection) }}: {{ row.moved[collection] }}</span>
              }
            }
          </td>
          <td class="text-ink-secondary">{{ by(row) | localized }}</td>
        </ng-template>
      </app-data-table>
    </ng-container>
  `,
  providers: [
    ...provideModal(),
    provideDataTable<MergeHistoryRow>({
      fetch: (query) => inject(MergeApi).history(inject(MERGE_KIND), query),
      headerKeys: [
        { key: 'createdAt', labelKey: 'lis.merge.historyColumns.when' },
        { key: 'kept', labelKey: 'lis.merge.historyColumns.kept', fixed: true },
        { key: 'moved', labelKey: 'lis.merge.historyColumns.moved' },
        { key: 'by', labelKey: 'lis.merge.historyColumns.by', hideable: true },
      ],
      limiter: true,
      emptyState: {
        empty: { illustration: 'box', titleKey: 'lis.merge.historyEmpty', descriptionKey: 'lis.merge.historyEmptyHint' },
      },
    }),
  ],
})
export class MergeHistory {
  private readonly kind = inject(MERGE_KIND);
  private readonly modals = inject(ModalService);
  protected readonly holdsOrder = HOLDS_ORDER[this.kind];

  constructor() {
    const store = injectDataTable<MergeHistoryRow>();
    inject(MERGE_DONE).pipe(takeUntilDestroyed()).subscribe(() => store.revalidate());
  }

  protected by(row: MergeHistoryRow) {
    return row.by?.name ?? row.by?.username ?? '—';
  }

  protected open(row: MergeHistoryRow): void {
    this.modals.open(MergeHistoryModal, { data: { kind: this.kind, row } }, 'top');
  }
}
