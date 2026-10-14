import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { Btn, Option, Select, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  Toolbar,
  injectDataTable,
  provideDataTable,
} from '@space/ui-entity';
import { of } from 'rxjs';

import { LocalListOptions, localList, localPage } from '../../core/data/local-list';
import { LabTest } from '../../core/data/models';
import { TestsStore } from '../../core/data/tests.store';
import { PrintingService } from '../../core/print/printing.service';
import { MoneyPipe } from '../../shared/money.pipe';
import { StatusBadge } from '../../shared/status-badge';
import { Toaster } from '../../shared/toaster';
import { TestFormModal } from './test-form-modal';

/**
 * How a query is matched against the catalogue.
 *
 * Declared once and shared by the table and the print action: printing the
 * "current view" only means anything if both apply the same search, filter and
 * sort — the print job just drops the paging.
 */
const TEST_LIST: LocalListOptions<LabTest> = {
  searchable: (test) => [test.code, test.name, test.category],
  column: (test, key) => (key === 'active' ? String(test.active) : ''),
  sorters: {
    code: (a, b) => Number(a.code) - Number(b.code) || a.code.localeCompare(b.code),
    name: (a, b) => a.name.localeCompare(b.name),
    price: (a, b) => a.price - b.price,
    team: (a, b) => a.team - b.team,
  },
  // Alphabetical, like the printed catalogue the lab already works from.
  defaultSort: (a, b) => a.name.localeCompare(b.name),
};

/**
 * The price list (`/price-list`).
 *
 * The old screen was a read-only table with an edit popup and no way to add,
 * remove or retire anything, and it printed by handing `window.print()` the
 * whole page — headers, nav and all. This one is a full list: search, a
 * status filter, add/edit/retire/delete, and a print that renders a clean
 * catalogue through the shared print host.
 *
 * Deleting a test is safe by design. Visits carry their own copy of every test
 * they charged for, so removing a row here changes nothing about what anyone
 * was billed — which is exactly what the confirm dialog says.
 */
@Component({
  selector: 'app-price-list-page',
  templateUrl: './price-list-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    TooltipDirective,
    MoneyPipe,
    StatusBadge,
  ],
  providers: [
    provideDataTable<LabTest>({
      fetch: (query) =>
        localList(inject(TestsStore).changes$, query, (rows) => rows, TEST_LIST),

      headerKeys: [
        { key: 'code', labelKey: 'cv.priceList.fields.code', sortable: true, class: 'w-24' },
        { key: 'name', labelKey: 'cv.priceList.fields.name', sortable: true, fixed: true },
        { key: 'price', labelKey: 'cv.priceList.fields.price', sortable: true, class: 'w-28' },
        { key: 'team', labelKey: 'cv.priceList.fields.team', sortable: true, class: 'w-28' },
        { key: 'lab', labelKey: 'cv.priceList.fields.lab', hideable: true, class: 'w-28' },
        { key: 'category', labelKey: 'cv.priceList.fields.category', hideable: true },
        { key: 'status', labelKey: 'common.status', class: 'w-32' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'cv.priceList.searchPlaceholder' },
      filter: { active: true, columns: ['active'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'cv.priceList.emptyTitle',
          descriptionKey: 'cv.priceList.emptyHint',
          actions: [
            {
              labelKey: 'cv.priceList.add',
              icon: 'plus',
              variant: 'primary',
              run: () => inject(ModalService).open(TestFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'cv.priceList.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class PriceListPage {
  private readonly tests = inject(TestsStore);
  private readonly table = injectDataTable<LabTest>();
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(Toaster);
  private readonly printing = inject(PrintingService);

  protected readonly count = this.tests.count;
  protected readonly seeding = signal(false);

  protected open(value: string): void {
    this.modals.open(TestFormModal, { data: { value } }, 'top');
  }

  protected toggleActive(test: LabTest, event: Event): void {
    event.stopPropagation();
    this.tests.setActive(test.id, !test.active);
    this.toaster.success(test.active ? 'cv.priceList.deactivated' : 'cv.priceList.activated');
  }

  protected remove(test: LabTest, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'cv.priceList.deleteTitle',
        messageKey: 'cv.priceList.deleteMessage',
        color: 'error',
        // Handed over so the dialog owns the wait, per its contract — the work
        // itself is synchronous here.
        action: () => of(this.tests.remove(test.id)),
      })
      .then((ok) => {
        if (ok) this.toaster.deleted('cv.priceList.deleted');
      });
  }

  /** Load the catalogue the app ships with, skipping codes already present. */
  protected async seed(): Promise<void> {
    this.seeding.set(true);
    try {
      const added = await this.tests.seedDefaults();
      this.toaster.success('cv.priceList.seeded', { count: added });
    } finally {
      this.seeding.set(false);
    }
  }

  /**
   * Prints what is on screen — the current search, filter and sort — rather
   * than the whole catalogue, so "print the enabled tests over 100 pounds" is
   * just a filter away.
   */
  protected print(): void {
    // Same query, paging lifted: the printed sheet is the whole filtered list,
    // not whichever twenty rows happen to be on screen.
    const { items } = localPage(
      this.tests.all(),
      { ...this.table.currentQuery(), page: 1, limit: Number.MAX_SAFE_INTEGER },
      TEST_LIST,
    );
    this.printing.printPriceList(items);
  }
}
