import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { Paginated } from '@space-core-http';
import { LocalizedPipe } from '@space-core-translate';
import { ModalService, provideModal } from '@space-ui/modal';
import { Alert, Badge, Btn, Card, Color, Icon, Loading, Pagination } from '@space-ui/ui';

import { Id } from '../../../core/models/hd.models';
import { BillReviewModal } from '../components/bill-review-modal';
import { CustomerSuccessApi } from '../data-access/customer-success.api';
import { CS_BILL_COLOR, CS_BILL_STATUS, CsBill } from '../data-access/customer-success.models';

/**
 * Bills tab — the client's invoices and the ones still awaiting a decision.
 *
 * Paginated rather than a data-table, because this is a panel inside the 360
 * view: `provideDataTable` owns a page's toolbar, search and column menu, none
 * of which belong to a tab that shows one client's invoices.
 *
 * Attaching a receipt is the one thing missing, and it is missing on purpose —
 * see `CustomerSuccessApi.reviewBill()`.
 */
@Component({
  selector: 'app-bills-tab',
  templateUrl: './bills-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    LocalizedPipe,
    Card,
    Btn,
    Badge,
    Alert,
    Icon,
    Loading,
    Pagination,
  ],
  providers: [...provideModal()],
})
export class BillsTab {
  readonly registerId = input.required<Id>();

  private readonly api = inject(CustomerSuccessApi);
  private readonly modals = inject(ModalService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly page = signal<Paginated<CsBill> | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  protected readonly bills = computed<CsBill[]>(() => this.page()?.items ?? []);

  /**
   * The shape `<sa-pagination>` reads: a flat map of numbers.
   *
   * `Pagination` from the http lib carries `mode` and `path` alongside the
   * counts, which the component's `{ [x: string]: number }` input rejects — so
   * the three keys it actually uses are lifted out rather than cast over.
   *
   * `limits` is fed this same `per` value so the page-size menu offers exactly
   * one option: the API ignores a `limit` parameter, and a menu that silently
   * changes nothing is worse than a menu with one entry.
   */
  protected readonly pager = computed<Record<string, number> | null>(() => {
    const pagination = this.page()?.pagination;
    if (!pagination || pagination.mode !== 'full') return null;
    return {
      current: pagination.current,
      per: pagination.per,
      total: pagination.total,
    };
  });

  protected readonly currentPage = computed(() => this.pager()?.['current'] ?? 1);

  /** Bills still waiting on a decision, surfaced above the list. */
  protected readonly pendingCount = computed(
    () => this.bills().filter((bill) => Number(bill.status) === CS_BILL_STATUS.underReview).length,
  );

  constructor() {
    // `registerId` is a required input, so the fetch waits for the first read.
    queueMicrotask(() => this.load(1));
  }

  protected color(bill: CsBill): Color {
    return (CS_BILL_COLOR[Number(bill.status)] ?? 'neutral') as Color;
  }

  protected isPending(bill: CsBill): boolean {
    return Number(bill.status) === CS_BILL_STATUS.underReview;
  }

  protected open(bill: CsBill): void {
    this.modals
      .open(BillReviewModal, { data: { bill } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((reviewed) => {
        // A settled bill changes state, so the page it sits on is refetched
        // rather than patched — the server also stamps the updater.
        if (reviewed) this.load(this.currentPage());
      });
  }

  protected load(page: number): void {
    this.loading.set(true);
    this.loadFailed.set(false);

    this.api
      .bills(this.registerId(), { page })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.page.set(result);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }
}
