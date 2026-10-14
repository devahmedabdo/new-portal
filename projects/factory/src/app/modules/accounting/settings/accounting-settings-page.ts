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
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import {
  Alert,
  Badge,
  Btn,
  Icon,
  Loading,
  Option,
  Select,
  Selection,
  ToastService,
} from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import {
  AccountingSettingsApi,
  AccountsApi,
} from '../data-access/accounting.api';
import {
  AccountLookup,
  AccountingSettings,
  AccountingSettingsPayload,
  PAYROLL_ACCOUNT_SLOTS,
  PayrollAccountSlot,
  REQUIRED_PAYROLL_SLOTS,
  INVENTORY_ACCOUNT_SLOTS,
  InventoryAccountSlot,
  RECEIVABLE_ACCOUNT_SLOTS,
  ReceivableAccountSlot,
  EXPENSE_ACCOUNT_SLOTS,
  ExpenseAccountSlot,
  TREASURY_ACCOUNT_SLOTS,
  TreasuryAccountSlot,
  canAutoPost,
} from '../data-access/accounting.models';

/** One picker: which slot, whether it must be filled, and what it holds. */
interface SlotRow {
  slot: PayrollAccountSlot;
  required: boolean;
}

const SLOT_ROWS: SlotRow[] = PAYROLL_ACCOUNT_SLOTS.map((slot) => ({
  slot,
  required: REQUIRED_PAYROLL_SLOTS.includes(slot),
}));

/**
 * The stock slots.
 *
 * Every one of them is required once `autoPostInventory` is on, because a
 * movement type with no account mapped **fails the posting of the movement** —
 * and a movement in the ledger with no entry behind it is a discrepancy between
 * the store and the books. There is no slot for a transfer: inventory is one
 * asset account, so a transfer would debit and credit it for the same amount.
 */
/**
 * The one inventory slot that is OPTIONAL.
 *
 * Every other movement type happens in any factory; issuing stock to a work
 * order does not. Requiring it would disarm `autoPostInventory` on every
 * installation that already had the other eight mapped, for an account they
 * will never use — the same call `recoverableTaxId` makes in the expense block.
 */
const OPTIONAL_INVENTORY_SLOTS: string[] = ['maintenanceExpenseId'];

const INVENTORY_ROWS = INVENTORY_ACCOUNT_SLOTS.map((slot) => ({
  slot,
  optional: OPTIONAL_INVENTORY_SLOTS.includes(slot),
}));

/**
 * The receivable and payable slots.
 *
 * All four are required once `autoPostInvoices` is on. They are what finally
 * DEBIT goods-received-not-invoiced — the account that only ever grew until
 * this layer existed — and what CREDIT revenue, which nothing in this ERP had
 * ever done.
 */
/**
 * The two exchange slots are **not** required to arm the switch.
 *
 * An installation that never transacts in a foreign currency has no difference
 * to book, and demanding them would be configuration for its own sake. They are
 * required at the moment a difference actually arises — the posting refuses
 * then, naming the slot, which is the only moment their absence matters.
 */
/*
 * Optional because each is demanded only at the moment it is needed: the
 * exchange accounts when a rate has actually moved, and the two tax accounts
 * when an invoice actually carries a tax. A factory that trades only at home
 * and is below the registration threshold maps none of the four.
 */
const OPTIONAL_RECEIVABLE_SLOTS: string[] = [
  'exchangeGainId',
  'exchangeLossId',
  'salesTaxPayableId',
  'purchaseTaxRecoverableId',
];

const RECEIVABLE_ROWS = RECEIVABLE_ACCOUNT_SLOTS.map((slot) => ({
  slot,
  optional: OPTIONAL_RECEIVABLE_SLOTS.includes(slot),
}));

/**
 * The expense slots.
 *
 * `recoverableTaxId` is optional for the same reason the exchange slots are: a
 * factory whose tax is not reclaimable never types the figure, and the posting
 * demands the account only at the moment a voucher actually carries one.
 *
 * There is no slot for the DEBIT. It comes from the expense category, which is
 * the whole reason that catalogue exists — mapping kinds of spending to accounts
 * here would be the category list again, in a second place.
 */
const OPTIONAL_EXPENSE_SLOTS: string[] = ['recoverableTaxId'];

const EXPENSE_ROWS = EXPENSE_ACCOUNT_SLOTS.map((slot) => ({
  slot,
  optional: OPTIONAL_EXPENSE_SLOTS.includes(slot),
}));

/**
 * The treasury's one slot, and it is OPTIONAL.
 *
 * So this block has no `mappable` guard and its switch is never blocked: a
 * transfer's two real accounts come from the treasury records themselves, and
 * the bank charge is demanded only at the moment a transfer actually carries a
 * fee. Requiring it up front would block a switch most factories need with
 * nothing mapped at all.
 */
const TREASURY_ROWS = TREASURY_ACCOUNT_SLOTS.map((slot) => ({
  slot,
  optional: true,
}));

/**
 * Accounting settings (`/accounting/settings`) — whether payroll reaches the
 * books, and which account each figure lands on.
 *
 * ## The whole block is submitted, always
 *
 * `PATCH /accounting-settings` **replaces** `payroll`: whatever it omits is
 * cleared. That is not the shape the rest of the API uses, and the reason is
 * structural — the server folds `null` to `undefined` app-wide, so no request
 * can say "clear this one slot". A form that submitted only what changed would
 * therefore wipe the rest, which is why this one always sends all six pickers.
 *
 * ## The switch is blocked, not just warned about
 *
 * Auto-posting cannot be turned on until the two accounts every run needs are
 * mapped. The alternative is a switch that turns on happily and then fails the
 * next payroll approval — the discovery moment being the last day of the month,
 * which is the worst one available.
 *
 * ## What a failure here costs
 *
 * Said in the open on the screen, because it is genuinely unlike the rest of the
 * app: once this is on, a posting that fails **fails the payroll approval**. The
 * books are the run's record, not a courtesy attached to it, so a half-done
 * approval is worse than a refused one.
 */
@Component({
  selector: 'app-accounting-settings-page',
  templateUrl: './accounting-settings-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    RouterLink,
    HasPermDirective,
    Select,
    Option,
    Selection,
    Btn,
    Icon,
    Badge,
    Alert,
    Loading,
  ],
})
export class AccountingSettingsPage {
  protected readonly PERM = PERM;
  protected readonly slots = SLOT_ROWS;
  protected readonly inventorySlots = INVENTORY_ROWS;
  protected readonly receivableSlots = RECEIVABLE_ROWS;
  protected readonly expenseSlots = EXPENSE_ROWS;
  protected readonly treasurySlots = TREASURY_ROWS;

  protected readonly settings = signal<AccountingSettings | null>(null);
  protected readonly accounts = signal<AccountLookup[]>([]);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly loadFailed = signal(false);

  private readonly api = inject(AccountingSettingsApi);
  private readonly accountsApi = inject(AccountsApi);
  private readonly permissions = inject(PermissionsService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(NonNullableFormBuilder);

  /**
   * Every slot of every block, always — see the note on the class.
   *
   * The two newer blocks are nested groups while payroll stays flat: payroll
   * was here first and flattening the others to match would collide on
   * `goodsReceivedNotInvoicedId`, which both inventory and receivables read.
   * Nesting also makes "submit this whole block" a single `getRawValue()`.
   */
  protected readonly form = this.fb.group({
    autoPostPayroll: false,
    salariesExpenseId: '',
    accruedSalariesId: '',
    deductionsId: '',
    advancesId: '',
    taxId: '',
    paymentAccountId: '',

    autoPostInventory: false,
    inventory: this.fb.group(
      Object.fromEntries(
        INVENTORY_ACCOUNT_SLOTS.map((slot) => [slot, '']),
      ) as Record<InventoryAccountSlot, string>,
    ),

    autoPostInvoices: false,
    receivables: this.fb.group(
      Object.fromEntries(
        RECEIVABLE_ACCOUNT_SLOTS.map((slot) => [slot, '']),
      ) as Record<ReceivableAccountSlot, string>,
    ),

    autoPostExpenses: false,
    expenses: this.fb.group(
      Object.fromEntries(
        EXPENSE_ACCOUNT_SLOTS.map((slot) => [slot, '']),
      ) as Record<ExpenseAccountSlot, string>,
    ),

    autoPostTreasury: false,
    treasury: this.fb.group(
      Object.fromEntries(
        TREASURY_ACCOUNT_SLOTS.map((slot) => [slot, '']),
      ) as Record<TreasuryAccountSlot, string>,
    ),
  });

  /** Mirrors the form so the guards below can be `computed`. */
  private readonly value = signal(this.form.getRawValue());

  protected readonly canEdit = computed(() =>
    this.permissions.has(PERM.accountingSettingsUpdate),
  );

  /** The two accounts every run needs, whatever else it produced. */
  protected readonly mappable = computed(() =>
    canAutoPost({
      salariesExpenseId: this.value().salariesExpenseId || undefined,
      accruedSalariesId: this.value().accruedSalariesId || undefined,
    }),
  );

  /** Mapped, but not completely — a run with tax or advances would still fail. */
  protected readonly partial = computed(() => {
    const value = this.value();
    return (
      this.mappable() &&
      PAYROLL_ACCOUNT_SLOTS.some((slot) => !value[slot])
    );
  });

  protected readonly dirty = computed(() => this.form.dirty);

  /**
   * Whether the stock mapping is complete.
   *
   * ALL of them, not a subset: once `autoPostInventory` is on, a movement type
   * with no account mapped fails the posting of the movement, and a movement in
   * the ledger with no entry behind it is a discrepancy between the store and
   * the books.
   */
  protected readonly inventoryMappable = computed(() => {
    const block = this.value().inventory as Record<string, string>;
    // The optional slot is excluded — see OPTIONAL_INVENTORY_SLOTS.
    return INVENTORY_ROWS.filter((row) => !row.optional).every(
      ({ slot }) => !!block?.[slot],
    );
  });

  /** Whether the receivable mapping is complete. All four, same reasoning. */
  protected readonly receivablesMappable = computed(() => {
    const block = this.value().receivables as Record<string, string>;
    // The exchange slots are excluded — see the note on OPTIONAL_RECEIVABLE_SLOTS.
    return RECEIVABLE_ROWS.filter((row) => !row.optional).every(
      ({ slot }) => !!block?.[slot],
    );
  });

  /**
   * Whether the expense mapping is complete.
   *
   * The two required slots only: an installation that never reclaims tax has no
   * recoverable-tax account to map, and demanding it would block a switch it
   * does not need.
   */
  protected readonly expensesMappable = computed(() => {
    const block = this.value().expenses as Record<string, string>;
    return EXPENSE_ROWS.filter((row) => !row.optional).every(
      ({ slot }) => !!block?.[slot],
    );
  });

  constructor() {
    this.accountsApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.accounts.set(rows));

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.value.set(this.form.getRawValue());

        // The switch cannot stay on once its own preconditions are gone — the
        // user unmapping an account is exactly when it would otherwise be left
        // armed and broken.
        // A switch cannot stay on once its own preconditions are gone — the
        // user unmapping an account is exactly when it would otherwise be left
        // armed and broken. One rule, applied to all three.
        const raw = this.form.getRawValue();
        const disarm: Record<string, boolean> = {};
        if (raw.autoPostPayroll && !this.mappable()) {
          disarm['autoPostPayroll'] = false;
        }
        if (raw.autoPostInventory && !this.inventoryMappable()) {
          disarm['autoPostInventory'] = false;
        }
        if (raw.autoPostInvoices && !this.receivablesMappable()) {
          disarm['autoPostInvoices'] = false;
        }
        if (raw.autoPostExpenses && !this.expensesMappable()) {
          disarm['autoPostExpenses'] = false;
        }
        if (Object.keys(disarm).length) {
          this.form.patchValue(disarm, { emitEvent: false });
          this.value.set(this.form.getRawValue());
        }
      });

    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.api
      .current()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (settings) => {
          this.settings.set(settings);
          this.reset(settings);
          this.loadFailed.set(false);
          this.loading.set(false);
        },
        error: () => {
          this.loadFailed.set(true);
          this.loading.set(false);
        },
      });
  }

  protected save(): void {
    if (this.saving() || !this.canEdit()) return;
    const value = this.form.getRawValue();

    // Every slot goes out, filled or not: the server replaces the block, so an
    // omitted one is a cleared one.
    const payroll: AccountingSettingsPayload['payroll'] = {};
    for (const { slot } of SLOT_ROWS) {
      const id = value[slot] as ObjectId;
      if (id) payroll[slot] = id;
    }

    const inventory: AccountingSettingsPayload['inventory'] = {};
    for (const { slot } of INVENTORY_ROWS) {
      const id = (value.inventory as Record<string, string>)[slot] as ObjectId;
      if (id) inventory[slot] = id;
    }

    const receivables: AccountingSettingsPayload['receivables'] = {};
    for (const { slot } of RECEIVABLE_ROWS) {
      const id = (value.receivables as Record<string, string>)[slot] as ObjectId;
      if (id) receivables[slot] = id;
    }

    const treasury: AccountingSettingsPayload['treasury'] = {};
    for (const { slot } of TREASURY_ROWS) {
      const id = (value.treasury as Record<string, string>)[slot] as ObjectId;
      if (id) treasury[slot] = id;
    }

    const expenses: AccountingSettingsPayload['expenses'] = {};
    for (const { slot } of EXPENSE_ROWS) {
      const id = (value.expenses as Record<string, string>)[slot] as ObjectId;
      if (id) expenses[slot] = id;
    }

    this.saving.set(true);
    this.api
      .update({
        autoPostPayroll: value.autoPostPayroll,
        payroll,
        autoPostInventory: value.autoPostInventory,
        inventory,
        autoPostInvoices: value.autoPostInvoices,
        receivables,
        autoPostExpenses: value.autoPostExpenses,
        expenses,
        autoPostTreasury: value.autoPostTreasury,
        treasury,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (settings) => {
          this.saving.set(false);
          this.settings.set(settings);
          this.reset(settings);
          this.toaster.show({
            icon: 'check-mark',
            message: this.transloco.translate('factory.accountingSettings.saved'),
            type: 'success',
          });
        },
        // The interceptor has shown the translated reason — a group or retired
        // account is the usual one. The form keeps the values so it can be fixed
        // rather than retyped.
        error: () => this.saving.set(false),
      });
  }

  protected revert(): void {
    const settings = this.settings();
    if (settings) this.reset(settings);
  }

  private reset(settings: AccountingSettings): void {
    const payroll = settings.payroll ?? {};
    const inventory = (settings.inventory ?? {}) as Record<string, string>;
    const receivables = (settings.receivables ?? {}) as Record<string, string>;
    const expenses = (settings.expenses ?? {}) as Record<string, string>;
    const treasury = (settings.treasury ?? {}) as Record<string, string>;

    this.form.reset({
      autoPostPayroll: settings.autoPostPayroll,
      salariesExpenseId: payroll.salariesExpenseId ?? '',
      accruedSalariesId: payroll.accruedSalariesId ?? '',
      deductionsId: payroll.deductionsId ?? '',
      advancesId: payroll.advancesId ?? '',
      taxId: payroll.taxId ?? '',
      paymentAccountId: payroll.paymentAccountId ?? '',

      autoPostInventory: settings.autoPostInventory ?? false,
      // Built from the slot LIST, not from the object's own keys, so a slot the
      // server has never held still resets to empty rather than staying at
      // whatever the form last had in it.
      inventory: Object.fromEntries(
        INVENTORY_ROWS.map(({ slot }) => [slot, inventory[slot] ?? '']),
      ) as never,

      autoPostInvoices: settings.autoPostInvoices ?? false,
      receivables: Object.fromEntries(
        RECEIVABLE_ROWS.map(({ slot }) => [slot, receivables[slot] ?? '']),
      ) as never,

      autoPostExpenses: settings.autoPostExpenses ?? false,
      expenses: Object.fromEntries(
        EXPENSE_ROWS.map(({ slot }) => [slot, expenses[slot] ?? '']),
      ) as never,

      autoPostTreasury: settings.autoPostTreasury ?? false,
      treasury: Object.fromEntries(
        TREASURY_ROWS.map(({ slot }) => [slot, treasury[slot] ?? '']),
      ) as never,
    });
    this.value.set(this.form.getRawValue());
  }
}
