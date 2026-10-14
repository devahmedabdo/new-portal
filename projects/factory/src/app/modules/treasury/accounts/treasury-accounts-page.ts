import { DatePipe, DecimalPipe } from '@angular/common';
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
import { TreasuryAccountsApi } from '../data-access/treasury.api';
import { TreasuryAccountRow, usableValue } from '../data-access/treasury.models';
import { TreasuryAccountFormModal } from './treasury-account-form-modal';

/**
 * Cashboxes and banks (`/treasury/accounts`).
 *
 * ## What this catalogue is FOR
 *
 * Before it, every payment and receipt in the ERP credited or debited the SAME
 * account. The books could say how much money the factory had and could not say
 * where any of it was — which makes a bank reconciliation impossible and a cash
 * count unfalsifiable, because no figure in the ledger claims to be any
 * particular drawer.
 *
 * ## There is NO BALANCE COLUMN, and that is deliberate
 *
 * Nothing here stores one and no endpoint returns one: what a till holds is the
 * sum of the vouchers that touched it, exactly as stock on hand is the sum of
 * the movements. A stored balance is a second opinion that drifts from the
 * ledger, and the drift stays invisible until somebody counts the drawer.
 *
 * The *opening balance* is on the row and is labelled as such — it is a
 * statement about one day, posted once. Rendering it as "balance" would be the
 * exact mistake the design avoids.
 *
 * ## The ledger account is the point of the row
 *
 * So it is not behind a column toggle. An account pointing at a liability
 * *still balances*: every voucher is accepted, the trial balance's columns
 * match, and the balance sheet reports the factory's cash as a debt with
 * nothing saying so. The server refuses it; seeing the account on the row is
 * how somebody notices before it matters.
 *
 * ## Deactivate, do not delete
 *
 * An account any voucher names cannot be deleted — a statement that cannot
 * resolve the name prints a blank row rather than an error. The delete button
 * stays, because an unused one is genuinely deletable and the refusal explains
 * itself.
 */
@Component({
  selector: 'app-treasury-accounts-page',
  templateUrl: './treasury-accounts-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    DecimalPipe,
    TranslocoDirective,
    LocalizedPipe,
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
    provideDataTable<TreasuryAccountRow>({
      fetch: (query) => inject(TreasuryAccountsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        {
          key: 'treasuryType',
          labelKey: 'factory.treasuryAccounts.fields.type',
        },
        { key: 'account', labelKey: 'factory.treasuryAccounts.fields.account' },
        {
          key: 'details',
          labelKey: 'factory.treasuryAccounts.fields.details',
          hideable: true,
        },
        {
          key: 'openingBalance',
          labelKey: 'factory.treasuryAccounts.fields.openingBalance',
          hideable: true,
        },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.treasuryAccounts.searchPlaceholder' },
      filter: { active: true, columns: ['treasuryType', 'isActive'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.treasuryAccounts.emptyTitle',
          descriptionKey: 'factory.treasuryAccounts.emptyHint',
          actions: [
            {
              labelKey: 'factory.treasuryAccounts.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.treasuryAccountsCreate,
              run: () => undefined,
            },
          ],
        },
        filtered: {
          titleKey: 'factory.treasuryAccounts.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TreasuryAccountsPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;

  private readonly api = inject(TreasuryAccountsApi);
  private readonly store = injectDataTable<TreasuryAccountRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?treasuryAccount=new` or `=<id>`. */
  protected readonly accountRoute = injectModalHost().bind({
    param: 'treasuryAccount',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        TreasuryAccountFormModal,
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
    this.accountRoute.open('new');
  }

  protected openRow(row: TreasuryAccountRow): void {
    this.accountRoute.open(row._id);
  }

  /**
   * What identifies this account in the real world, as plain text.
   *
   * A bank is known by its number, a till by where it stands — so one column
   * carries whichever half the row actually has, rather than two mostly-empty
   * ones. The custodian is rendered beside it in the template instead: its name
   * is a `LocalizedText` and needs the pipe, which a string helper cannot do.
   */
  protected details(row: TreasuryAccountRow): string {
    if (row.treasuryType === 'bank') {
      return [row.bankName, row.branch, row.accountNumber || row.iban]
        .filter(Boolean)
        .join(' · ');
    }
    return row.location ?? '';
  }

  protected remove(row: TreasuryAccountRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.treasuryAccounts.deleteTitle',
        messageKey: 'factory.treasuryAccounts.deleteMessage',
        color: 'error',
        action: () =>
          this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.treasuryAccounts.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
