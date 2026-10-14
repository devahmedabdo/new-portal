import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError, ListQuery } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { LeaveBalancesApi } from '../data-access/hr.api';
import { LeaveBalanceRow } from '../data-access/hr.models';
import { LeaveBalanceFormModal } from './leave-balance-form-modal';
import { OpenYearModal } from './open-year-modal';

/** Balances are read a year at a time; the current one is the useful default. */
function withYear(query: ListQuery): ListQuery {
  if (query.columns?.['year']) return query;
  return { ...query, columns: { ...query.columns, year: new Date().getFullYear() } };
}

/**
 * Leave balances (`/hr/leave-balances`) — one employee's entitlement to one kind
 * of leave, for one year.
 *
 * ONLY ENTITLEMENT IS EDITABLE ANYWHERE ON THIS SCREEN. Used, pending and
 * remaining days are derived from the leave requests; a hand-edited `usedDays`
 * would be a number that disagrees with the requests it summarises. Entitlement
 * is the one figure a human genuinely grants, so it is the one figure offered.
 *
 * The RECALCULATE action is not a nicety. The three counters are a cache of an
 * aggregation over the requests, and this installation runs without MongoDB
 * transactions — so an approval that fails half-way can leave the cache
 * disagreeing with the requests. Recalculating repairs that deterministically
 * and does nothing when everything already agrees.
 */
@Component({
  selector: 'app-leave-balances-page',
  templateUrl: './leave-balances-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<LeaveBalanceRow>({
      fetch: (query) => inject(LeaveBalancesApi).list(withYear(query)),

      headerKeys: [
        { key: 'employee', labelKey: 'factory.hr.fields.employee', fixed: true },
        { key: 'leaveType', labelKey: 'factory.leaveBalances.fields.leaveType' },
        { key: 'year', labelKey: 'factory.leaveBalances.fields.year' },
        { key: 'entitledDays', labelKey: 'factory.leaveBalances.fields.entitled' },
        { key: 'usedDays', labelKey: 'factory.leaveBalances.fields.used' },
        { key: 'pendingDays', labelKey: 'factory.leaveBalances.fields.pending' },
        { key: 'remainingDays', labelKey: 'factory.leaveBalances.fields.remaining' },
        { key: 'notes', labelKey: 'factory.common.fields.notes', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.leaveBalances.searchPlaceholder' },
      filter: { active: true, columns: ['employeeId', 'leaveTypeId', 'year'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.leaveBalances.emptyTitle',
          descriptionKey: 'factory.leaveBalances.emptyHint',
          actions: [
            {
              labelKey: 'factory.leaveBalances.openYear',
              icon: 'calendar',
              variant: 'primary',
              perm: PERM.leaveBalancesCreate,
              run: () => inject(ModalRouteService).openParam('balance', 'open-year'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.leaveBalances.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class LeaveBalancesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(LeaveBalancesApi);
  private readonly store = injectDataTable<LeaveBalanceRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * One route param drives both modals: `open-year` opens the year-opener,
   * anything else is a balance id (or `new`).
   */
  protected readonly balanceRoute = injectModalHost().bind({
    param: 'balance',
    open: (value: unknown) => {
      const ref =
        value === 'open-year'
          ? this.modalService.open(OpenYearModal, {}, 'top')
          : this.modalService.open(LeaveBalanceFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /** Rebuild the counters from the requests. Safe at any time — see the class note. */
  protected recalculate(row: LeaveBalanceRow): void {
    this.api
      .recalculate(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('factory.leaveBalances.recalculated'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: LeaveBalanceRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.leaveBalances.deleteTitle',
        messageKey: 'factory.leaveBalances.deleteMessage',
        color: 'error',
        action: () =>
          this.api
            .remove(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.leaveBalances.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
