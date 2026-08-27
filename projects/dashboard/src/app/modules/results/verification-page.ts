import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { ConfirmService, provideModal } from '@space-ui/modal';
import { Badge, Breadcrumb, Btn, Option, PageTitle, provideBreadcrumb, Select, ToastService } from '@space-ui/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, injectDataTable, provideDataTable, Toolbar } from '@space-ui-entity';

import { RESULT_STATUSES, isAbnormalFlag } from '../../core/models/lis.enums';
import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { ResultsApi } from './data-access/results.api';
import { ResultRow, canVerify } from './data-access/results.models';

/**
 * Verification queue (`/results/verification`) — API guide section 5.6.
 *
 * Lists results waiting for supervisor sign-off. Verifying flips the visit
 * item to `verified` and may complete the whole visit, so the row leaves the
 * queue on success. The endpoint rejects a result that is still `pending`
 * (nothing entered) or already verified.
 */
@Component({
  selector: 'app-verification-page',
  templateUrl: './verification-page.html',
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
    Badge,
    HasPermDirective,
    DatePipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([
      { labelKey: 'lis.results.title', link: ['/results/verification'] },
    ]),
    provideDataTable<ResultRow>({
      // The queue is everything already entered but not yet signed off.
      fetch: (query) =>
        inject(ResultsApi).list({
          ...query,
          columns: { status: 'resulted', ...(query.columns ?? {}) },
        }),

      headerKeys: [
        { key: 'visitItem', labelKey: 'lis.results.fields.test', fixed: true },
        { key: 'flags', labelKey: 'lis.results.fields.flags' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'performedAt', labelKey: 'lis.results.fields.performedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions' },
      ],

      limiter: true,
      filter: { active: true, columns: ['status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.results.queueEmptyTitle',
          descriptionKey: 'lis.results.queueEmptyHint',
        },
        filtered: {
          titleKey: 'lis.results.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class VerificationPage {
  protected readonly PERM = PERM;
  protected readonly statuses = RESULT_STATUSES;
  protected readonly canVerify = canVerify;

  private readonly api = inject(ResultsApi);
  private readonly store = injectDataTable<ResultRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  /** Abnormal values in a result — what the supervisor is signing off on. */
  protected abnormalCount(result: ResultRow): number {
    return (result.items ?? []).filter((item) => isAbnormalFlag(item.flag)).length;
  }

  protected verify(result: ResultRow, event: Event): void {
    event.stopPropagation();
    if (!canVerify(result)) return;

    void this.confirm
      .ask({
        titleKey: 'lis.results.verifyTitle',
        messageKey: 'lis.results.verifyMessage',
        color: 'success',
        action: () => this.api.verify(result._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          message: this.transloco.translate('lis.results.verified'),
          icon: 'circle-check',
          type: 'success',
        });
        // Signed off — the row leaves the queue.
        this.store.removeItems((row) => row._id === result._id);
        this.store.revalidate();
      });
  }
}
