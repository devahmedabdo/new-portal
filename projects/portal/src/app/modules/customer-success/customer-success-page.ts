import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { DataTable, Toolbar, injectDataTable, provideDataTable } from '@space-ui-entity';

import { CustomerSuccessApi } from './data-access/customer-success.api';
import { CS_QUEUE, CS_QUEUES, CsClientRow, CsQueue } from './data-access/customer-success.models';
import { BtnsGroup, Btn } from '@space-ui/ui';

/**
 * Customer success hub (`/customer-success?queue=periodic|expiry|expired`).
 *
 * One table, three queues. They return the same row shape from three paths, so
 * a segmented control swaps the endpoint rather than the page — switching
 * queues keeps the pager, the search box and the scroll position.
 *
 * The queue lives in the URL so a queue is linkable and survives a reload. The
 * legacy kept it in `?tab=` too, but rewrote invalid values with a polling
 * `initCheck()` loop; here an unrecognised value simply falls back to
 * `periodic` on read.
 */
@Component({
  selector: 'app-customer-success-page',
  templateUrl: './customer-success-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, Toolbar, BtnsGroup, DataTable, Btn],
  providers: [
    provideDataTable<CsClientRow>({
      /*
       * `fetch` runs per request, and reads the queue from the URL rather than
       * from the component — the query param is already the source of truth,
       * and reaching back into the page would mean the provider depended on
       * the very component it is provided by.
       *
       * A search term ignores the queue entirely: `customer-success/search`
       * spans all clients, which is the point of searching from here.
       */
      fetch: (query) => {
        const route = inject(ActivatedRoute);
        const api = inject(CustomerSuccessApi);

        const term = typeof query.search === 'string' ? query.search.trim() : '';
        if (term) return api.search(term);

        return api.queue(readQueue(route.snapshot.queryParamMap.get('queue')), query);
      },

      search: { placeholder: 'hd.cs.searchPlaceholder' },

      headerKeys: [
        { key: 'client', labelKey: 'hd.cs.fields.client', fixed: true },
        { key: 'periodic_at', labelKey: 'hd.cs.fields.lastPeriodic' },
        { key: 'last', labelKey: 'hd.cs.fields.lastContact' },
        { key: 'next', labelKey: 'hd.cs.fields.nextContact' },
        { key: 'expire_at', labelKey: 'hd.cs.fields.expiresAt' },
      ],

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'hd.cs.emptyTitle',
          descriptionKey: 'hd.cs.emptyHint',
        },
        filtered: {
          titleKey: 'hd.cs.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class CustomerSuccessPage {
  protected readonly queues = CS_QUEUES;

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** Seeded from the URL so a deep link opens on the right queue. */
  readonly queue = signal<CsQueue>(readQueue(this.route.snapshot.queryParamMap.get('queue')));

  private readonly store = injectDataTable<CsClientRow>();

  protected select(queue: CsQueue): void {
    if (this.queue() === queue) return;
    this.queue.set(queue);

    // Refetch only once the URL has actually changed — `fetch` reads the query
    // param, so revalidating before the navigation settles would re-request the
    // queue we just left.
    void this.router
      .navigate([], {
        relativeTo: this.route,
        queryParams: { queue },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      })
      .then(() => this.store.revalidate());
  }

  protected open(row: CsClientRow): void {
    void this.router.navigate(['/customer-success', row.key]);
  }

  /**
   * How overdue the next contact is. Drives the row's traffic light — an
   * account nobody has called is the whole point of this queue.
   */
  protected overdue(row: CsClientRow): boolean {
    const next = row.connection?.next?.created_at;
    return !!next && new Date(next).getTime() < Date.now();
  }
}

function readQueue(raw: string | null): CsQueue {
  return (CS_QUEUES as readonly string[]).includes(raw ?? '')
    ? (raw as CsQueue)
    : CS_QUEUE.periodic;
}
