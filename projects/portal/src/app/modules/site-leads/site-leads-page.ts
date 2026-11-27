import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Option, Select } from '@space/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { LeadCountsService } from '../../core/errors/lead-counts.service';
import { SiteLeadsApi } from './data-access/site-leads.api';
import { LEAD_STATES, LeadState, SiteLeadRow } from './data-access/site-leads.models';
import { LeadFollowData, LeadFollowModal } from './lead-follow-modal';

const TONE: Record<LeadState, 'warning' | 'primary' | 'success' | 'neutral' | 'error'> = {
  new: 'warning',
  contacted: 'primary',
  demo: 'primary',
  won: 'success',
  lost: 'neutral',
};

/**
 * Demo requests (`/leads`) — what the landing's «اطلب ديمو» brought in, newest
 * first, and where each stands: called, demo given, won, lost. See
 * `apps/admin/src/modules/site-leads/FRONTEND.md`.
 */
@Component({
  selector: 'app-site-leads-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Toolbar, DataTable, FilterMenu, FilterField, FilterColumn, Select, Option, Badge, Btn, DatePipe],
  providers: [
    ...provideModal(),
    provideDataTable<SiteLeadRow>({
      fetch: (query) => inject(SiteLeadsApi).list(query),
      headerKeys: [
        { key: 'lab', labelKey: 'portal.leads.fields.lab', fixed: true },
        { key: 'phone', labelKey: 'portal.leads.fields.phone' },
        { key: 'city', labelKey: 'portal.leads.fields.city', hideable: true },
        { key: 'edition', labelKey: 'portal.leads.fields.edition', hideable: true },
        { key: 'createdAt', labelKey: 'portal.leads.fields.createdAt' },
        { key: 'leadState', labelKey: 'portal.leads.fields.state' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'portal.leads.searchPlaceholder' },
      filter: { active: true, columns: ['leadState', 'edition'] },
      emptyState: {
        empty: { illustration: 'box', titleKey: 'portal.leads.emptyTitle', descriptionKey: 'portal.leads.emptyHint' },
        filtered: { titleKey: 'portal.leads.noMatch', badgeKey: 'common.filtered', badgeTone: 'neutral' },
      },
    }),
  ],
  template: `
    <ng-container *transloco="let t">
      <app-data-table [stickyHeader]="true">
        <app-toolbar>
          <app-filter-menu>
            <ng-template filterField="leadState" [label]="t('portal.leads.fields.state')">
              <sa-select class="w-full" filterColumn>
                <sa-option value="" [label]="t('common.all')"></sa-option>
                @for (state of states; track state) {
                  <sa-option [value]="state" [label]="t('portal.leads.states.' + state)"></sa-option>
                }
              </sa-select>
            </ng-template>
            <ng-template filterField="edition" [label]="t('portal.leads.fields.edition')">
              <sa-select class="w-full" filterColumn>
                <sa-option value="" [label]="t('common.all')"></sa-option>
                @for (edition of editions; track edition) {
                  <sa-option [value]="edition" [label]="t('portal.leads.editions.' + edition)"></sa-option>
                }
              </sa-select>
            </ng-template>
          </app-filter-menu>
        </app-toolbar>

        <ng-template #rowTpl let-row>
          <td class="px-4 py-3" data-lead-row>
            <span class="block font-medium text-ink">{{ row.lab }}</span>
            <span class="block text-xs text-ink-secondary">{{ row.name }}</span>
          </td>
          <td class="px-4 py-3">
            <a class="text-success-600 hover:underline dark:text-success-400" dir="ltr" [href]="'https://wa.me/' + digits(row.phone)" target="_blank" rel="noopener">{{ row.phone }}</a>
          </td>
          <td class="px-4 py-3 text-xs text-ink-secondary">{{ row.city || '—' }}</td>
          <td class="px-4 py-3 text-xs">{{ t('portal.leads.editions.' + row.edition) }}</td>
          <td class="px-4 py-3 text-xs text-ink-secondary">{{ row.createdAt | date: 'yyyy-MM-dd HH:mm' }}</td>
          <td class="px-4 py-3">
            <sa-badge [color]="tone(row.leadState)" [full_rounded]="true">{{ t('portal.leads.states.' + row.leadState) }}</sa-badge>
          </td>
          <td class="px-4 py-3">
            <sa-btn variant="" icon="edit" (clicked)="open(row)" data-lead-open>{{ t('portal.leads.follow') }}</sa-btn>
          </td>
        </ng-template>
      </app-data-table>
    </ng-container>
  `,
})
export class SiteLeadsPage {
  protected readonly states = LEAD_STATES;
  protected readonly editions = ['online', 'offline', 'unsure'];

  private readonly modals = inject(ModalService);
  private readonly store = injectDataTable<SiteLeadRow>();
  private readonly counts = inject(LeadCountsService);

  protected tone(state: LeadState) {
    return TONE[state] ?? 'neutral';
  }

  protected digits(phone: string): string {
    return String(phone ?? '').replace(/\D/g, '');
  }

  protected open(lead: SiteLeadRow): void {
    const ref = this.modals.open(LeadFollowModal, { data: { lead } satisfies LeadFollowData }, 'top');
    ref.closed.subscribe((changed) => {
      if (!changed) return;
      this.store.revalidate();
      this.counts.refresh();
    });
  }
}
