import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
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
import { formatQuantity, usableValue } from '../../manufacturing/data-access/manufacturing.models';
import { CuttingPatternsApi } from '../data-access/slitting.api';
import {
  CuttingPatternRow,
  rollCountOf,
  usedWidthOf,
} from '../data-access/slitting.models';
import { CuttingPatternFormModal } from './cutting-pattern-form-modal';

/**
 * The pattern catalogue (`/slitting/cutting-patterns`) — the named cuts a mill
 * runs again and again.
 *
 * ## `designedForWidth` is a LABEL, and the column says so
 *
 * The same "4 × 550" pattern fits a 2,200 mm jumbo and does not fit an 1,800 mm
 * one. Nothing here refuses anything: the check lives on the cutting order,
 * where the reel is actually known. Shown beside the total so a picker can be
 * scanned by the reel it was meant for, which is how an operator looks for one.
 *
 * ## The total width is the sum of the lines
 *
 * Derived on a detail read server-side and derived here for the list, never
 * stored — a column would be a second answer free to disagree with the lines.
 *
 * ## A pattern that has been run cannot be deleted
 *
 * The server refuses it (`PATTERN_IN_USE`), because every past cut names it and
 * a deleted pattern makes those cuts unreadable. Deactivate keeps it out of the
 * picker without touching history, which is why both actions exist.
 */
@Component({
  selector: 'app-cutting-patterns-page',
  templateUrl: './cutting-patterns-page.html',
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
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<CuttingPatternRow>({
      fetch: (query) => inject(CuttingPatternsApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'lines', labelKey: 'factory.cuttingPatterns.fields.lines' },
        { key: 'rollCount', labelKey: 'factory.cuttingOrders.fields.rollCount' },
        { key: 'totalWidth', labelKey: 'factory.cuttingPatterns.fields.totalWidth' },
        {
          key: 'designedForWidth',
          labelKey: 'factory.cuttingPatterns.fields.designedForWidth',
          hideable: true,
        },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.cuttingPatterns.searchPlaceholder' },
      filter: { active: true, columns: ['isActive'] },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.cuttingPatterns.emptyTitle',
          descriptionKey: 'factory.cuttingPatterns.emptyHint',
          actions: [
            {
              labelKey: 'factory.cuttingPatterns.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.cuttingPatternsCreate,
              run: () => inject(ModalRouteService).openParam('pattern', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.cuttingPatterns.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class CuttingPatternsPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;
  protected readonly quantity = formatQuantity;

  private readonly api = inject(CuttingPatternsApi);
  private readonly store = injectDataTable<CuttingPatternRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly patternRoute = injectModalHost().bind({
    param: 'pattern',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        CuttingPatternFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /** `4 × 550 + 2 × 400` — how a slitter operator reads a pattern out loud. */
  protected recipeOf(row: CuttingPatternRow): string {
    return (row.lines ?? [])
      .map((line) => `${line.count || 1} × ${line.width}`)
      .join('  +  ');
  }

  /** The sum of the lines. Derived, here as on the server. */
  protected totalWidth(row: CuttingPatternRow): number {
    return usedWidthOf(row.lines);
  }

  protected rollCount(row: CuttingPatternRow): number {
    return rollCountOf(row.lines);
  }

  /**
   * The pattern is wider than the reel it names.
   *
   * Not refused anywhere — `designedForWidth` is a label — but it is a pattern
   * that will not post against that reel, and the list is where somebody
   * notices before an operator does.
   */
  protected exceedsDesign(row: CuttingPatternRow): boolean {
    const design = Number(row.designedForWidth) || 0;
    return Boolean(design) && this.totalWidth(row) > design;
  }

  protected toggleActive(row: CuttingPatternRow): void {
    this.api
      .update(row._id, { isActive: !row.isActive })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.common.saved'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: CuttingPatternRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.cuttingPatterns.deleteTitle',
        messageKey: 'factory.cuttingPatterns.deleteMessage',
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
          message: this.transloco.translate('factory.cuttingPatterns.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
