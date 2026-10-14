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
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import {
  Alert,
  Badge,
  Btn,
  Datepicker,
  DatepickerService,
  Kpi,
  Loading,
  Option,
  Select,
  TooltipDirective,
  provideDatepicker,
} from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { FilterPanel } from '../../../shared/filter-panel/filter-panel';
import { REPORT_RANGES } from '../../../shared/report-ranges';
import { AccountingReportsApi } from '../data-access/accounting.api';
import { GeneralLedger, GeneralLedgerSection } from '../data-access/accounting.models';

/**
 * The general ledger (`/accounting/reports/general-ledger`) — the bound book.
 *
 * ## What it is, and why it is not the account ledger with a picker
 *
 * The account ledger answers "what happened on this account". This answers
 * "what happened", and it is read front to back: one section per account, each
 * opening with its brought-forward balance, then every movement in date order,
 * then the figure it closes on. An auditor asked for the general ledger is
 * asking for exactly this document, and handing them a picker and eighty
 * screenshots is not it.
 *
 * ## ONE request, whatever the chart looks like
 *
 * The server composes it from three aggregations — the chart, every opening
 * balance at once, every line in the period grouped by account — rather than
 * two per account. A hundred and sixty round trips is what the obvious
 * implementation costs and it is what this avoids.
 *
 * ## Sections collapse, and start collapsed when there are many
 *
 * A year's ledger is thousands of rows. Opening every section at once gives a
 * page nobody can navigate, so a book with more than a handful of sections
 * opens folded — the headers alone are already a useful summary, because each
 * carries its opening balance, its movement and its closing figure.
 *
 * ## Empty accounts are dropped, unlike on the trial balance
 *
 * The opposite choice on purpose. A trial balance is a census of the chart,
 * where a missing account reads as one that does not exist. A general ledger is
 * a narrative, and forty accounts reporting nothing bury the ones where
 * something happened. The toggle is there for the census reading.
 */
@Component({
  selector: 'app-general-ledger-page',
  templateUrl: './general-ledger-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    // Page-scoped: the provider sets the config, and without a page-scoped
    // service the picker resolves the ROOT one and shows the shipped list.
    provideDatepicker({ ranges: REPORT_RANGES }),
    DatepickerService,
  ],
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
})
export class GeneralLedgerPage {
  protected readonly PERM = PERM;

  protected readonly report = signal<GeneralLedger | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  private readonly api = inject(AccountingReportsApi);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly filters = this.fb.group({
    /**
     * The period, as ONE value: `{ from, to }`.
     *
     * Empty is meaningful here — everything ever posted — which is the correct
     * default for a ledger, the same reasoning the trial balance follows. But
     * the opening balances only exist when there IS a `from`: there is nothing
     * before the beginning of the books.
     */
    range: this.fb.control<{ from?: string; to?: string } | null>(null),
    departmentId: '',
    /** The census reading. Off by default — see the class note. */
    includeEmpty: false,
  });

  /**
   * How many filters are set. Drives the panel's badge and its Reset.
   *
   * Mirrored through `valueChanges` — see the constructor — rather than read
   * from `getRawValue()` inside the `computed`: that call is not a signal read,
   * so the computed would memoise on nothing and the badge would show the count
   * the page opened with, for ever.
   */
  private readonly filterValue = signal(this.filters.getRawValue());

  protected readonly applied = computed(() => {
    const v = this.filterValue();
    return [
      v.range?.from || v.range?.to,
      v.departmentId,
      v.includeEmpty,
    ].filter(Boolean).length;
  });

  protected readonly sections = computed(() => this.report()?.sections ?? []);

  /**
   * Which sections are open, by account id.
   *
   * A `Set` rather than a flag per row, because the rows are the server's and
   * carrying UI state on them means rebuilding them to toggle one.
   */
  private readonly opened = signal(new Set<string>());

  protected isOpen(section: GeneralLedgerSection): boolean {
    return this.opened().has(String(section.account._id));
  }

  protected toggle(section: GeneralLedgerSection): void {
    const id = String(section.account._id);
    this.opened.update((open) => {
      const next = new Set(open);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  protected openAll(): void {
    this.opened.set(new Set(this.sections().map((s) => String(s.account._id))));
  }

  protected closeAll(): void {
    this.opened.set(new Set());
  }

  protected readonly allOpen = computed(
    () =>
      this.sections().length > 0 &&
      this.opened().size === this.sections().length,
  );

  /** Zero on healthy books. Shown rather than thrown — see the trial balance. */
  protected readonly unbalanced = computed(
    () => (this.report()?.totals.difference ?? 0) !== 0,
  );

  constructor() {
    this.filters.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.filterValue.set(this.filters.getRawValue()));

    this.load();
  }

  protected load(): void {
    const { range, departmentId, includeEmpty } = this.filters.getRawValue();
    this.loading.set(true);

    this.api
      .generalLedger({
        from: range?.from || undefined,
        to: range?.to || undefined,
        departmentId: departmentId || undefined,
        includeEmpty: includeEmpty || undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (report) => {
          this.report.set(report);
          this.loadFailed.set(false);
          this.loading.set(false);

          /*
           * A short book opens; a long one folds.
           *
           * Five sections are a page somebody reads. Fifty are a page somebody
           * scrolls past, so the headers — which already carry the opening,
           * the movement and the closing figure — are the useful view.
           */
          this.opened.set(
            report.sections.length <= 5
              ? new Set(report.sections.map((s) => String(s.account._id)))
              : new Set(),
          );
        },
        error: () => {
          this.loadFailed.set(true);
          this.loading.set(false);
        },
      });
  }

  protected clear(): void {
    this.filters.setValue({ range: null, departmentId: '', includeEmpty: false });
    this.load();
  }

  /** One account's own statement — the same rows, on their own page. */
  protected openAccount(accountId: ObjectId): void {
    const { range } = this.filters.getRawValue();
    void this.router.navigate(['/accounting/reports/ledger', accountId], {
      queryParams: {
        ...(range?.from ? { from: range.from } : {}),
        ...(range?.to ? { to: range.to } : {}),
      },
    });
  }
}
