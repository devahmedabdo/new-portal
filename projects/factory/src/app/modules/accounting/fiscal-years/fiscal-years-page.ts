import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import { Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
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
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { FiscalYearsApi } from '../data-access/accounting.api';
import { FiscalYearRow } from '../data-access/accounting.models';
import { FiscalYearFormModal } from './fiscal-year-form-modal';

/**
 * Fiscal years (`/accounting/fiscal-years`) — the financial calendar.
 *
 * A short list by nature: one row per year, and a factory adds one a year. So
 * this screen is a way in rather than a workspace — the work happens on
 * `/accounting/fiscal-years/:id`, where each month can be closed.
 *
 * **`yearStatus`, not `status`.** The badge on the left is the soft-delete
 * lifecycle every ERP record has; the one beside it is whether the year still
 * accepts entries. Both can be true of one row at once, which is why they are
 * two columns and not one.
 *
 * Deleting is offered but rarely possible: the server refuses a closed year and
 * one that carries any journal entry. Which is correct — a year with entries is
 * a year that happened.
 */
@Component({
  selector: 'app-fiscal-years-page',
  templateUrl: './fiscal-years-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    TooltipDirective,
    HasPermDirective,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<FiscalYearRow>({
      fetch: (query) => inject(FiscalYearsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'year', labelKey: 'factory.fiscalYears.fields.year' },
        { key: 'range', labelKey: 'factory.fiscalYears.fields.range', hideable: true },
        { key: 'periods', labelKey: 'factory.fiscalYears.fields.closedPeriods' },
        { key: 'yearStatus', labelKey: 'factory.fiscalYears.fields.yearStatus' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.fiscalYears.searchPlaceholder' },
      filter: { active: true, columns: ['yearStatus'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.fiscalYears.emptyTitle',
          // The one empty state in this app that blocks another screen: with no
          // year, every journal entry is refused with `noFiscalYearForDate`.
          descriptionKey: 'factory.fiscalYears.emptyHint',
          actions: [
            {
              labelKey: 'factory.fiscalYears.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.fiscalYearsCreate,
              run: () => inject(ModalRouteService).openParam('fiscalYear', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.fiscalYears.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class FiscalYearsPage {
  protected readonly PERM = PERM;

  private readonly api = inject(FiscalYearsApi);
  private readonly store = injectDataTable<FiscalYearRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?fiscalYear=new` or `?fiscalYear=<id>`. */
  protected readonly yearRoute = injectModalHost().bind({
    param: 'fiscalYear',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        FiscalYearFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /** How many of the year's months are locked — `3 / 12`. */
  protected closedCount(row: FiscalYearRow): string {
    const periods = row.periods ?? [];
    return `${periods.filter((p) => p.isClosed).length} / ${periods.length}`;
  }

  protected open(row: FiscalYearRow): void {
    void this.router.navigate(['/accounting/fiscal-years', row._id]);
  }

  protected remove(row: FiscalYearRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.fiscalYears.deleteTitle',
        messageKey: 'factory.fiscalYears.deleteMessage',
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
          message: this.transloco.translate('factory.fiscalYears.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
