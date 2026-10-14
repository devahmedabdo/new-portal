import { DatePipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { combineLatest } from 'rxjs';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { ModalService, provideModal } from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Datepicker,
  Kpi,
  Loading,
  Option,
  Select,
  TooltipDirective,
} from '@space/ui';
import { DatepickerService, provideDatepicker } from '@space/ui';

import { FilterPanel } from '../../../shared/filter-panel/filter-panel';
import { REPORT_RANGES } from '../../../shared/report-ranges';

import { ObjectId } from '../../../core/models/erp.models';
import { AccountsApi, AccountingReportsApi } from '../data-access/accounting.api';
import { AccountLedger, AccountLookup, LedgerRow } from '../data-access/accounting.models';
import { JournalEntryModal } from '../journal/journal-entry-modal';

/**
 * One account's statement (`/accounting/reports/ledger/:accountId`).
 *
 * ## Oldest first, with a running balance
 *
 * The opposite order to the register, and deliberately: a ledger is read as a
 * running balance, which only makes sense forwards. The opening line is
 * everything posted before `from`; with no `from` it is zero, because there is
 * nothing before the beginning.
 *
 * ## The account picker changes the route, not just the data
 *
 * `:accountId` is in the URL so a statement can be linked to, bookmarked and
 * sent to somebody. Switching accounts navigates rather than refetching in
 * place, which keeps that true.
 *
 * ## A row opens its voucher
 *
 * "This line moved 120,000 — as part of what?" is the next question, and the
 * whole entry (both sides, every other line) is the answer.
 */
@Component({
  selector: 'app-account-ledger-page',
  templateUrl: './account-ledger-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FilterPanel,
    TooltipDirective,
    ReactiveFormsModule,
    TranslocoDirective,
    RouterLink,
    DatePipe,
    DecimalPipe,
    LocalizedPipe,
    Datepicker,
    Select,
    Option,
    Btn,
    Badge,
    Kpi,
    Alert,
    Loading,
  ],
  providers: [
    provideDatepicker({ ranges: REPORT_RANGES }),
    DatepickerService,...provideModal()],
})
export class AccountLedgerPage {
  /**
   * The account and the range, read off `ActivatedRoute`.
   *
   * Not signal inputs: `provideRouter` here has no
   * `withComponentInputBinding()`, so neither a param nor a query param ever
   * reaches an `input()` — the screen would render with `accountId` unset and
   * throw NG0950. Every other screen in this app reads the route directly.
   *
   * And the OBSERVABLE, not a snapshot: switching account or applying a range
   * navigates to this same route, which reuses the component. A snapshot would
   * leave the first account on screen while the URL said another.
   */
  protected readonly accountId = signal<ObjectId>('');
  protected readonly from = signal('');
  protected readonly to = signal('');

  protected readonly ledger = signal<AccountLedger | null>(null);
  protected readonly accounts = signal<AccountLookup[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(AccountingReportsApi);
  private readonly accountsApi = inject(AccountsApi);
  private readonly modalService = inject(ModalService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly filters = this.fb.group({
    accountId: '',
    /**
     * The period, as ONE value: `{ from, to }`.
     *
     * The picker is in range mode and writes both keys together, so the two can
     * never be half-set — which is what a pair of single pickers allowed, and
     * what made "from is after to" a state the screen had to think about.
     *
     * `null` when nothing is chosen, never `{ from: '', to: '' }`: the picker
     * reads a falsy value as "no range" and would otherwise render two Invalid
     * Dates.
     */
    range: this.fb.control<{ from?: string; to?: string } | null>(null),
  });

  /**
   * How many filters are set. Drives the panel's badge and its Reset.
   *
   * A range counts as ONE, because it is one control and one decision — two
   * would make the badge read "2 filters" after a single click on "this month".
   *
   * Read off the URL-backed signals rather than the form: on this page the
   * query params are the source of truth, and the form is seeded FROM them.
   */
  protected readonly applied = computed(
    () => [this.from() || this.to(), this.accountId()].filter(Boolean).length,
  );

  /** Debit total minus credit total over the shown rows — the period's movement. */
  protected readonly movement = computed(() => {
    const rows = this.ledger()?.rows ?? [];
    return {
      debit: rows.reduce((sum, row) => sum + row.debit, 0),
      credit: rows.reduce((sum, row) => sum + row.credit, 0),
      count: rows.length,
    };
  });

  constructor() {
    this.accountsApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.accounts.set(rows));

    // Route-driven: one subscription to both, so a navigation to this same
    // route reloads instead of the component having to be re-created.
    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([params, query]) => {
        const id = params.get('accountId') ?? '';
        const from = query.get('from') ?? '';
        const to = query.get('to') ?? '';

        this.accountId.set(id);
        this.from.set(from);
        this.to.set(to);

        this.filters.setValue(
          /*
           * BOTH ends, or `null`. Never one.
           *
           * In range mode the picker's `writeValue` reads both keys and builds
           * a `Date` from each, so a half-set value yields an **Invalid Date**
           * and `NG02100: InvalidPipeArgument` the moment the control renders —
           * which kills the whole page, not just the picker. A URL carrying
           * only `from` is exactly that case, and it reaches here from a
           * hand-edited link or an old bookmark.
           *
           * Nothing is lost by showing an empty picker for one: the query
           * params are this page's source of truth and still drive the report
           * beneath it. The form simply declines to display a period it cannot
           * display correctly.
           */
          { accountId: id, range: from && to ? { from, to } : null },
          { emitEvent: false },
        );
        if (id) this.load(id, from, to);
      });
  }

  protected apply(): void {
    const { accountId, range } = this.filters.getRawValue();
    if (!accountId) return;

    const from = range?.from ?? '';
    const to = range?.to ?? '';

    void this.router.navigate(['/accounting/reports/ledger', accountId], {
      queryParams: {
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      },
    });
  }

  protected clear(): void {
    void this.router.navigate([
      '/accounting/reports/ledger',
      this.accountId(),
    ]);
  }

  /** The whole entry behind one line. */
  protected openEntry(row: LedgerRow): void {
    this.modalService.open(JournalEntryModal, { data: { id: row.entryId } }, 'top');
  }

  private load(accountId: ObjectId, from: string, to: string): void {
    this.loading.set(true);
    this.api
      .ledger(accountId, { from: from || undefined, to: to || undefined })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (ledger) => {
          this.ledger.set(ledger);
          this.loadFailed.set(false);
          this.loading.set(false);
        },
        error: () => {
          this.loadFailed.set(true);
          this.loading.set(false);
        },
      });
  }
}
