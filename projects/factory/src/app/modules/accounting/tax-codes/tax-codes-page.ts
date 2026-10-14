import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import {
  Btn,
  Option,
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
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { TaxCodesApi } from '../data-access/tax-code.api';
import { TaxCodeRow } from '../data-access/tax-code.models';
import { TaxCodeFormModal } from './tax-code-form-modal';

/**
 * Tax codes (`/accounting/tax-codes`).
 *
 * ## A catalogue, not a tax engine
 *
 * It stores rates; it does not derive them. There is no place-of-supply rule
 * here, no exemption certificate, no reverse charge and no withholding — that
 * is legal logic which changes by decree and cannot be tested until after it
 * has been wrong. What the ERP has always refused is a system that *decides*
 * the rate; recording the rate the factory has decided is the opposite thing.
 *
 * So there is no formula builder and no conditions on this screen. Four fields.
 *
 * ## The rate column is the point of the row
 *
 * Not behind a column toggle, for the reason the expense category's account
 * column is not: a wrong rate produces invoices that balance perfectly while
 * every one of them bills the wrong amount, and seeing it on the row is how
 * somebody notices before a customer does.
 *
 * ## Editing a rate re-prices nothing
 *
 * Every invoice snapshots `taxRate` when it is written, so raising 14% to 15%
 * changes what the next invoice charges and leaves every invoice already raised
 * saying exactly what was billed. That is what the edit hint says, because
 * "will this reprice my history" is the first thing anybody wonders here.
 *
 * ## Deactivate, do not delete
 *
 * A code any invoice names cannot be deleted — draft ones included. Every
 * invoice raised under it points at it for ever, and a tax return that cannot
 * resolve the name prints a blank row rather than an error. The delete button
 * stays, because an unused code is genuinely deletable and the refusal explains
 * itself when it comes.
 */
@Component({
  selector: 'app-tax-codes-page',
  templateUrl: './tax-codes-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    LocalizedPipe,
    DecimalPipe,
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
    provideDataTable<TaxCodeRow>({
      fetch: (query) => inject(TaxCodesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'rate', labelKey: 'factory.taxCodes.fields.rate' },
        { key: 'appliesTo', labelKey: 'factory.taxCodes.fields.appliesTo' },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.taxCodes.searchPlaceholder' },
      filter: { active: true, columns: ['isActive', 'appliesTo'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.taxCodes.emptyTitle',
          descriptionKey: 'factory.taxCodes.emptyHint',
          actions: [
            {
              labelKey: 'factory.taxCodes.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.taxCodesCreate,
              run: () => undefined,
            },
          ],
        },
        filtered: {
          titleKey: 'factory.taxCodes.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TaxCodesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(TaxCodesApi);
  private readonly store = injectDataTable<TaxCodeRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?taxCode=new` or `=<id>`. */
  protected readonly codeRoute = injectModalHost().bind({
    param: 'taxCode',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        TaxCodeFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /**
   * `false` and `undefined` are different answers.
   *
   * `usableValue` elsewhere reads `isActive`; here the same rule applies and a
   * row that predates the column must not read as deactivated.
   */
  protected usable(row: TaxCodeRow): string {
    return row.isActive === false ? 'false' : 'true';
  }

  protected openNew(): void {
    this.codeRoute.open('new');
  }

  protected openRow(row: TaxCodeRow): void {
    this.codeRoute.open(row._id);
  }

  protected remove(row: TaxCodeRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.taxCodes.deleteTitle',
        messageKey: 'factory.taxCodes.deleteMessage',
        color: 'error',
        action: () =>
          this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.taxCodes.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
