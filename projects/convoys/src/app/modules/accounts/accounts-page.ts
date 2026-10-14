import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ConfirmService } from '@space/ui-modal';
import { Alert, Btn, Card, Icon, PageHeadActions, TooltipDirective } from '@space/ui';
import { of, tap } from 'rxjs';

import { ConvoysStore } from '../../core/data/convoys.store';
import { Visit } from '../../core/data/models';
import { convoyTotals, testBreakdown, visitTotals } from '../../core/data/money';
import { VisitsStore } from '../../core/data/visits.store';
import { ExcelService } from '../../core/export/excel.service';
import { PrintingService } from '../../core/print/printing.service';
import { MoneyPipe } from '../../shared/money.pipe';
import { StatTile } from '../../shared/stat-tile';
import { Toaster } from '../../shared/toaster';

/**
 * The convoy's books (`/accounts`).
 *
 * The figures here differ from the old screen's on purpose, and the difference
 * is documented in `core/data/money.ts`: the split between the lab and the team
 * is taken over everything BILLED, and what has actually come in is reported
 * separately as `collected`. The old screen counted a patient's tests toward
 * the shares only once they had paid in full, which meant a convoy with
 * outstanding balances reported a team share of nearly nothing.
 *
 * Debts are actionable rather than informational: the whole reason to look at
 * this list during a convoy is to chase the people on it, so each row can be
 * settled where it sits.
 */
@Component({
  selector: 'app-accounts-page',
  templateUrl: './accounts-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DatePipe],
  imports: [
    TranslocoDirective,
    DatePipe,
    Card,
    Btn,
    Icon,
    Alert,
    TooltipDirective,
    MoneyPipe,
    StatTile,
    PageHeadActions,
  ],
})
export class AccountsPage {
  private readonly visits = inject(VisitsStore);
  private readonly convoys = inject(ConvoysStore);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(Toaster);
  private readonly printing = inject(PrintingService);
  private readonly excel = inject(ExcelService);
  private readonly date = inject(DatePipe);

  protected readonly convoy = this.convoys.active;
  protected readonly rows = this.visits.current;

  protected readonly totals = computed(() => convoyTotals(this.rows()));

  /** "Name · 27 Aug 2026", or nothing at all when no convoy is open. */
  protected readonly convoyLabel = computed(() => {
    const convoy = this.convoy();
    if (!convoy) return '';
    return `${convoy.name} · ${this.date.transform(convoy.date, 'mediumDate')}`;
  });

  protected readonly debtors = computed(() =>
    this.rows()
      .map((visit) => ({ visit, totals: visitTotals(visit) }))
      .filter((row) => row.totals.due > 0)
      .sort((a, b) => b.totals.due - a.totals.due),
  );

  protected readonly byTest = computed(() => testBreakdown(this.rows()));

  protected settle(visit: Visit): void {
    void this.confirm
      .ask({
        titleKey: 'cv.visits.settleTitle',
        messageKey: 'cv.visits.settleMessage',
        color: 'success',
        action: () => of(null).pipe(tap(() => this.visits.settle(visit.id))),
      })
      .then((ok) => {
        if (ok) this.toaster.success('cv.visits.settled');
      });
  }

  protected print(): void {
    this.printing.printAccounts(this.rows());
  }

  protected exportExcel(): void {
    void this.excel.exportAccounts(this.rows(), this.convoy());
  }
}
