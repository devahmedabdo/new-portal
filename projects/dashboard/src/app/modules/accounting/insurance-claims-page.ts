import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ModalService, provideModal } from '@space-ui/modal';
import { Breadcrumb, Btn, Option, PageTitle, provideBreadcrumb, Select } from '@space-ui/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, injectDataTable, provideDataTable, Toolbar } from '@space-ui-entity';

import { INSURANCE_CLAIM_STATUSES } from '../../core/models/lis.enums';
import { PERM } from '../../core/permissions/perm-keys';
import { MoneyPipe } from '../../shared/money/money.pipe';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { InsuranceClaimsApi } from './data-access/accounting.api';
import { InsuranceClaimRow } from './data-access/accounting.models';
import { ClaimStatusModal } from './claim-status-modal';

/**
 * Insurance claims (`/insurance/claims`) — API guide section 6.3.
 *
 * Claims are raised by the visit transaction; the only write is moving one
 * through its status flow (pending, submitted, approved / rejected, paid).
 */
@Component({
  selector: 'app-insurance-claims-page',
  templateUrl: './insurance-claims-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Breadcrumb,
    PageTitle,
    Select,
    Option,
    Btn,
    HasPermDirective,
    LocalizedPipe,
    DatePipe,
    MoneyPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([{ labelKey: 'lis.claims.title', link: ['/insurance/claims'] }]),
    provideDataTable<InsuranceClaimRow>({
      fetch: (query) => inject(InsuranceClaimsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.claims.fields.code', fixed: true },
        { key: 'company', labelKey: 'lis.claims.fields.company' },
        { key: 'patient', labelKey: 'lis.claims.fields.patient', hideable: true },
        { key: 'amount', labelKey: 'lis.claims.fields.amount' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'createdAt', labelKey: 'lis.claims.fields.raisedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions' },
      ],

      limiter: true,
      search: { placeholder: 'lis.claims.searchPlaceholder' },
      filter: { active: true, columns: ['status', 'insuranceCompany'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.claims.emptyTitle',
          descriptionKey: 'lis.claims.emptyHint',
        },
        filtered: {
          titleKey: 'lis.claims.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class InsuranceClaimsPage {
  protected readonly PERM = PERM;
  protected readonly statuses = INSURANCE_CLAIM_STATUSES;

  private readonly store = injectDataTable<InsuranceClaimRow>();
  private readonly modalService = inject(ModalService);

  /**
   * The embedded name for a populated reference. A claim's patient and its
   * insurance company both carry a PLAIN name — they are proper nouns, not
   * translatable content — so there is nothing to localize here.
   */
  protected nameOf(value: unknown): string | null {
    if (!value || typeof value === 'string') return null;
    return (value as { name?: string }).name ?? null;
  }

  protected changeStatus(claim: InsuranceClaimRow, event: Event): void {
    event.stopPropagation();
    this.modalService
      .open(ClaimStatusModal, { data: { claim } }, 'top')
      .closed.subscribe((changed) => {
        if (changed) this.store.revalidate();
      });
  }
}
