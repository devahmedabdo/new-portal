import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import { Badge, Btn, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { CurrenciesApi } from '../data-access/currency.api';
import { usableValue } from '../../hr/data-access/hr.models';
import { CurrencyRow } from '../data-access/currency.models';
import { CurrencyFormModal } from './currency-form-modal';

/**
 * Currencies (`/accounting/currencies`) — configuration, not a workspace.
 *
 * A factory deals in two or three, so this is a short list somebody sets up once
 * and revisits when a new supplier invoices in something else.
 *
 * ## The base currency is the whole point of the screen
 *
 * It is the functional currency of the books: every journal line is denominated
 * in it, and every foreign amount is converted to it before it is posted.
 * Moving it does **not** re-denominate history — it silently redefines what
 * every past number meant, and a trial balance still balances afterwards. So it
 * has its own action, its own confirmation, and its own endpoint rather than
 * being a checkbox on the edit form.
 *
 * The base row also cannot be deleted or deactivated: books cannot be kept in a
 * currency nobody may choose.
 */
@Component({
  selector: 'app-currencies-page',
  templateUrl: './currencies-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    Badge,
    Btn,
    TooltipDirective,
    HasPermDirective,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<CurrencyRow>({
      fetch: (query) => inject(CurrenciesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'symbol', labelKey: 'factory.currencies.fields.symbol' },
        {
          key: 'decimals',
          labelKey: 'factory.currencies.fields.decimals',
          hideable: true,
        },
        { key: 'isBaseCurrency', labelKey: 'factory.currencies.fields.isBaseCurrency' },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.currencies.searchPlaceholder' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.currencies.emptyTitle',
          descriptionKey: 'factory.currencies.emptyHint',
          actions: [
            {
              labelKey: 'factory.currencies.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.currenciesCreate,
              run: () => undefined,
            },
          ],
        },
        filtered: {
          titleKey: 'factory.currencies.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class CurrenciesPage {
  protected readonly PERM = PERM;
  /** `isActive` as the value the shared badge renders. Reused, not re-written. */
  protected readonly usable = usableValue;

  private readonly api = inject(CurrenciesApi);
  private readonly store = injectDataTable<CurrencyRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?currency=new` or `?currency=<id>`. */
  protected readonly currencyRoute = injectModalHost().bind({
    param: 'currency',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        CurrencyFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  protected openNew(): void {
    this.currencyRoute.open('new');
  }

  protected openRow(row: CurrencyRow): void {
    this.currencyRoute.open(row._id);
  }

  /**
   * Moves the base currency, behind a confirmation that says what it means.
   *
   * The message is deliberately blunt: the danger is not that the change is
   * hard to undo, it is that **nothing visibly happens**. Past entries keep
   * their numbers, every report still balances, and the only difference is that
   * those numbers now claim to be in a different currency.
   */
  protected setBase(row: CurrencyRow, event: Event): void {
    event.stopPropagation();
    if (row.isBaseCurrency) return;

    void this.confirm
      .ask({
        titleKey: 'factory.currencies.setBaseTitle',
        messageKey: 'factory.currencies.setBaseMessage',
        color: 'warning',
        action: () =>
          this.api
            .setBase(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check',
          message: this.transloco.translate('factory.currencies.baseChanged'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: CurrencyRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.currencies.deleteTitle',
        messageKey: 'factory.currencies.deleteMessage',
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
          message: this.transloco.translate('factory.currencies.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
