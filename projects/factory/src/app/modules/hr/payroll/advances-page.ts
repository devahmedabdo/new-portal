import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import {
  Badge,
  Btn,
  Option,
  SaControl,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';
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
import { AdvancesApi } from '../data-access/hr.api';
import { AdvanceRow, AdvanceStatus, advanceTermsLocked } from '../data-access/hr.models';
import { AdvanceFormModal } from './advance-form-modal';

/**
 * Salary advances (`/hr/advances`) — money paid ahead of payday, recovered from
 * it in instalments.
 *
 * AN ADVANCE IS A SCHEDULE, NOT AN AMOUNT, which is why it is its own record
 * rather than a payroll input: an input belongs to one month, an advance spans
 * several, and something has to remember how much is left.
 *
 * THE REMAINDER ONLY MOVES AT APPROVAL. It is recomputed from committed payslips
 * rather than decremented — a decrement applied twice is silently wrong forever
 * — and "committed" means an approved or paid period. So after merely
 * *processing* a run the full remainder is still showing, and that is correct
 * rather than a bug. Recalculate rebuilds it when an interrupted approval left
 * the two disagreeing.
 */
@Component({
  selector: 'app-advances-page',
  templateUrl: './advances-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    DecimalPipe,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    SaControl,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<AdvanceRow>({
      fetch: (query) => inject(AdvancesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'employee', labelKey: 'factory.hr.fields.employee' },
        { key: 'amount', labelKey: 'factory.advances.fields.amount' },
        { key: 'schedule', labelKey: 'factory.advances.fields.schedule' },
        { key: 'remainingAmount', labelKey: 'factory.advances.fields.remaining' },
        { key: 'advanceStatus', labelKey: 'common.status' },
        { key: 'date', labelKey: 'factory.advances.fields.date', hideable: true },
        { key: 'reason', labelKey: 'factory.leaveRequests.fields.reason', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.advances.searchPlaceholder' },
      filter: { active: true, columns: ['employeeId', 'advanceStatus', 'startPeriod'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.advances.emptyTitle',
          descriptionKey: 'factory.advances.emptyHint',
          actions: [
            {
              labelKey: 'factory.advances.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.advancesCreate,
              run: () => inject(ModalRouteService).openParam('advance', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.advances.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class AdvancesPage {
  protected readonly PERM = PERM;
  protected readonly termsLocked = advanceTermsLocked;

  private readonly api = inject(AdvancesApi);
  private readonly store = injectDataTable<AdvanceRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly advanceRoute = injectModalHost().bind({
    param: 'advance',
    open: (value: unknown) => {
      const ref = this.modalService.open(AdvanceFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  protected statusColor(status: AdvanceStatus): 'success' | 'primary' | 'warning' | 'neutral' {
    if (status === 'settled') return 'success';
    if (status === 'active') return 'primary';
    if (status === 'suspended') return 'warning';
    return 'neutral';
  }

  protected suspend(row: AdvanceRow): void {
    this.act(
      'factory.advances.suspendTitle',
      'factory.advances.suspendMessage',
      'warning',
      () => this.api.suspend(row._id),
      'factory.advances.suspended',
    );
  }

  protected resume(row: AdvanceRow): void {
    this.act(
      'factory.advances.resumeTitle',
      'factory.advances.resumeMessage',
      'success',
      () => this.api.resume(row._id),
      'factory.advances.resumed',
    );
  }

  protected cancel(row: AdvanceRow): void {
    this.act(
      'factory.advances.cancelTitle',
      'factory.advances.cancelMessage',
      'warning',
      () => this.api.cancel(row._id),
      'factory.advances.cancelled',
    );
  }

  /** Rebuild the remainder from the payslips. Idempotent — safe at any time. */
  protected recalculate(row: AdvanceRow): void {
    this.api
      .recalculate(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('factory.advances.recalculated'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: AdvanceRow): void {
    this.act(
      'factory.advances.deleteTitle',
      'factory.advances.deleteMessage',
      'error',
      () => this.api.remove(row._id),
      'factory.advances.deleted',
    );
  }

  private act(
    titleKey: string,
    messageKey: string,
    color: 'success' | 'warning' | 'error',
    call: () => Observable<unknown>,
    doneKey: string,
  ): void {
    void this.confirm.ask({ titleKey, messageKey, color,
        action: () =>
          call()
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: color === 'error' ? 'delete' : 'check-mark',
          message: this.transloco.translate(doneKey),
          type: color === 'error' ? 'error' : 'success',
        });
        this.store.revalidate();
      });
  }
}
