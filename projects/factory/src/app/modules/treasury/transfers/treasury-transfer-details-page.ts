import { DatePipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ConfirmService } from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Datepicker,
  Kpi,
  Loading,
  Option,
  SaControl,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import { switchMap, tap } from 'rxjs';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { ViewField } from '../../../shared/view-field/view-field';
import { AccountsApi } from '../../accounting/data-access/accounting.api';
import { AccountLookup } from '../../accounting/data-access/accounting.models';
import { TransfersApi, TreasuryAccountsApi } from '../data-access/treasury.api';
import {
  amountLeaving,
  canPostTransfer,
  canReverseTransfer,
  hasJournalEntry,
  noTargetReason,
  TransferPayload,
  TransferRow,
  transferIsEditable,
  transferTargets,
  TreasuryAccountLookup,
} from '../data-access/treasury.models';
import { PrintingService } from '../../../shared/print/printing.service';
import { MoneyPipe } from '../../../shared/money.pipe';
import { LiveDocumentBanner, liveDocument } from '../../../shared/live-document/live-document';

/**
 * Carries the loaded row out of the `load` factory.
 *
 * `FormStore` exposes the form, not the record behind it, and this screen needs
 * the record for the lifecycle, the posting link and the reversal pair.
 */
interface TransferHolder {
  row: TransferRow | null;
}

const TRANSFER_HOLDER = new InjectionToken<TransferHolder>(
  'treasury-transfer-details-holder',
);

/**
 * One treasury transfer, whole (`/treasury/transfers/:id`).
 *
 * ## Why this is a page and not the dialog that created it
 *
 * Keying a transfer is four fields. *Reading* one is a different job: what left
 * against what arrived, what the bank charged, whether it reached the books at
 * all, and which document reversed which. And the two acts that matter — *Post*
 * and *Reverse* — carry their own permission and their own consequences, which
 * a create dialog is the wrong place to offer.
 *
 * ## `posted` with no journal entry is ORDINARY
 *
 * `autoPostTreasury` is off until the factory maps its accounts, and until then
 * a posted transfer books no entry and `journalEntryId` stays null. The
 * document is still the factory's record of the movement. This screen says so
 * out loud — showing "posted" beside an empty entry link and explaining nothing
 * is how somebody concludes the posting failed and posts it again somewhere
 * else.
 *
 * ## The reversal returns the NEW transfer
 *
 * `POST /:id/reverse` writes an equal and opposite transfer and answers with
 * *that* one. So this navigates to it rather than reloading — the user asked
 * for a correction and the correction is a different document.
 *
 * **Both rows count.** The original stays, marked `reversed`, and the two net
 * to zero only if both are read. The pair is rendered as a pair for that
 * reason: a reversal shown alone reads as money arriving from nowhere.
 *
 * ## The fee is not reversed, and the screen says why
 *
 * A bank does not refund its charge because the transfer was a mistake. The
 * confirmation says so before anybody presses it, because "equal and opposite"
 * otherwise implies the charge comes back.
 */
@Component({
  selector: 'app-treasury-transfer-details-page',
  templateUrl: './treasury-transfer-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LiveDocumentBanner,
    DatePipe,
    DecimalPipe,
    ReactiveFormsModule,
    TranslocoDirective,
    LocalizedPipe,
    HasPermDirective,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Datepicker,
    Card,
    Kpi,
    Badge,
    Btn,
    Alert,
    Loading,
    TooltipDirective,
    ViewField,
    MoneyPipe,
  ],
  providers: [
    {
      provide: TRANSFER_HOLDER,
      useFactory: (): TransferHolder => ({ row: null }),
    },
    provideFormStore<TransferRow, TransferRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          transferDate: fb.control('', Validators.required),
          fromTreasuryAccountId: fb.control<ObjectId | null>(
            null,
            Validators.required,
          ),
          toTreasuryAccountId: fb.control<ObjectId | null>(
            null,
            Validators.required,
          ),
          amount: fb.control<number | null>(null, [
            Validators.required,
            Validators.min(0.01),
          ]),
          feeAmount: fb.control<number | null>(null),
          feeAccountId: fb.control<ObjectId | null>(null),
          instrumentNo: fb.control(''),
          reference: fb.control(''),
          notes: fb.control(''),
        });
      },
      /* `paramMap`, not `snapshot` — the router reuses the component, and a
         reversal navigates from one transfer to another. */
      load: () => {
        const holder = inject(TRANSFER_HOLDER);
        const api = inject(TransfersApi);

        return inject(ActivatedRoute).paramMap.pipe(
          switchMap((params) => api.get(params.get('id') as ObjectId)),
          tap((row) => (holder.row = row)),
        );
      },
      toForm: (row) => ({
        transferDate: String(row.transferDate).slice(0, 10),
        fromTreasuryAccountId: String(row.fromTreasuryAccountId),
        toTreasuryAccountId: String(row.toTreasuryAccountId),
        amount: row.amount,
        feeAmount: row.feeAmount ?? null,
        feeAccountId: row.feeAccountId ? String(row.feeAccountId) : null,
        instrumentNo: row.instrumentNo ?? '',
        reference: row.reference ?? '',
        notes: row.notes ?? '',
      }),
      submit: (value) => {
        const v = value as Record<string, any>;
        const holder = inject(TRANSFER_HOLDER);
        const text = (raw: unknown) => String(raw ?? '').trim() || undefined;

        const body: TransferPayload = {
          transferDate: v['transferDate'],
          fromTreasuryAccountId: v['fromTreasuryAccountId'],
          toTreasuryAccountId: v['toTreasuryAccountId'],
          amount: Number(v['amount']) || 0,
          feeAmount: Number(v['feeAmount']) || 0,
          feeAccountId: v['feeAccountId'] || undefined,
          instrumentNo: text(v['instrumentNo']),
          reference: text(v['reference']),
          notes: text(v['notes']),
        };

        return inject(TransfersApi).update(holder.row!._id, body);
      },
      successToastKey: 'factory.treasuryTransfers.saved',
      embedded: true,
    }),
  ],
})
export class TreasuryTransferDetailsPage {
  protected readonly PERM = PERM;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    TransferRow,
    TransferRow
  >;
  protected readonly form = this.store.form;

  private readonly holder = inject(TRANSFER_HOLDER);
  private readonly api = inject(TransfersApi);
  private readonly accountsApi = inject(TreasuryAccountsApi);
  private readonly chartApi = inject(AccountsApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly printing = inject(PrintingService);

  protected readonly row = signal<TransferRow | null>(null);
  protected readonly busy = signal(false);
  protected readonly accounts = signal<TreasuryAccountLookup[]>([]);

  /**
   * The chart, for the charge picker.
   *
   * `/accounts/lookup` already drops group headings and retired accounts, so
   * the TYPE is the only scope left — and it is the one that matters: a charge
   * booked to the cash account inflates the balance the transfer just reduced,
   * and it BALANCES.
   */
  private readonly chart = signal<AccountLookup[]>([]);

  protected readonly expenseAccounts = computed(() =>
    this.chart().filter((row) => row.type === 'expense'),
  );

  /** Worth saying out loud: an empty picker otherwise reads as still-loading. */
  protected readonly noExpenseAccounts = computed(
    () => this.chart().length > 0 && this.expenseAccounts().length === 0,
  );


  protected readonly loading = computed(() => this.store.status() === 'loading');

  /** A `FormGroup` is not a signal — everything derived reads this mirror. */
  private readonly formValue = signal<Record<string, any>>({});

  /** Only a draft is editable; the server refuses the PATCH on anything else. */
  protected readonly readOnly = computed(() => !transferIsEditable(this.row()));

  protected readonly canPost = computed(() => canPostTransfer(this.row()));
  protected readonly canReverse = computed(() => canReverseTransfer(this.row()));

  /**
   * A committed transfer the books do not know about.
   *
   * Not an error — `autoPostTreasury` is off until somebody arms it — but it
   * must be *said*, or the empty entry link reads as a failure.
   */
  protected readonly postedWithoutEntry = computed(() => {
    const row = this.row();
    return !!row && row.transferStatus !== 'draft' && !hasJournalEntry(row);
  });

  /** What actually left the source, live while the draft is edited. */
  protected readonly leaving = computed(() =>
    amountLeaving({
      amount: Number(this.formValue()['amount']) || 0,
      feeAmount: Number(this.formValue()['feeAmount']) || 0,
    }),
  );

  protected readonly hasFee = computed(
    () => (Number(this.formValue()['feeAmount']) || 0) > 0,
  );

  private readonly sourceId = computed(
    () => this.formValue()['fromTreasuryAccountId'] as ObjectId | null,
  );

  /** Same-account and cross-currency excluded, exactly as on the create form. */
  protected readonly targets = computed(() =>
    transferTargets(this.accounts(), this.sourceId()),
  );

  protected readonly emptyTargets = computed(() =>
    noTargetReason(this.accounts(), this.sourceId()),
  );

  /**
   * Keeps this page current while somebody else works on the same document —
   * see `liveDocument`. Unsaved edits are never overwritten; the banner asks.
   */
  protected readonly live = liveDocument({
    type: 'erp_treasury_transfers',
    reload: () => this.store.reload(),
    dirty: () => this.form.dirty,
  });

  constructor() {
    this.accountsApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.accounts.set(rows));

    this.chartApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.chart.set(rows));


    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() =>
        this.formValue.set(this.form.getRawValue() as Record<string, any>),
      );

    effect(() => {
      if (this.store.status() !== 'loaded') return;

      const row = this.holder.row;
      if (!row || row === this.row()) return;

      this.row.set(row);
      // Seeded here as well as from `valueChanges`: the load patches the form
      // without a user touching it, and a mirror fed only by changes would read
      // empty until somebody did.
      this.formValue.set(this.form.getRawValue() as Record<string, any>);
    });
  }

  // ── lifecycle actions ─────────────────────────────────────────────────────

  /**
   * Commits the movement to the books.
   *
   * The confirmation says what it commits: after this the transfer cannot be
   * edited or deleted, and the correction is a second document. Handing the
   * request to the dialog is what puts the spinner on its button and keeps a
   * refusal on screen.
   */
  protected post(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    this.busy.set(true);
    void this.confirm
      .ask({
        titleKey: 'factory.treasuryTransfers.postTitle',
        messageKey: 'factory.treasuryTransfers.postMessage',
        color: 'success',
        action: () =>
          this.api.post(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        this.busy.set(false);
        if (!done) return;
        this.toaster.show({
          icon: 'circle-check',
          type: 'success',
          message: this.transloco.translate('factory.treasuryTransfers.posted'),
        });
        // Reload rather than patch: posting stamps who and when, may attach a
        // journal entry, and switches the whole form to the record view.
        this.store.reload();
      });
  }

  /**
   * Undoes a posted transfer with an equal and opposite one.
   *
   * **Stays on the original** and reloads it. The endpoint answers with the new
   * reversing transfer, but `ConfirmService.ask` resolves to a plain boolean —
   * it owns the request so the dialog can spin and hold a refusal — so the
   * result never reaches here.
   *
   * That turns out to be the better screen anyway: the reloaded original comes
   * back marked `reversed` with `reversedBy` naming its counterpart, so the user
   * sees the PAIR. Jumping to the reversal alone would show one half of a
   * correction that only nets to zero when both are read.
   */
  protected reverse(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    this.busy.set(true);
    void this.confirm
      .ask({
        titleKey: 'factory.treasuryTransfers.reverseTitle',
        // Says the charge does not come back — "equal and opposite" otherwise
        // implies it does, and the source ends up short by the fee with nobody
        // expecting it.
        messageKey: 'factory.treasuryTransfers.reverseMessage',
        color: 'warning',
        action: () =>
          this.api.reverse(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        this.busy.set(false);
        if (!done) return;
        this.toaster.show({
          icon: 'reload',
          type: 'warning',
          message: this.transloco.translate(
            'factory.treasuryTransfers.reversed',
          ),
        });
        this.store.reload();
      });
  }

  /** Drafts only — a posted transfer is corrected by a reversal. */
  protected remove(): void {
    const row = this.row();
    if (!row) return;

    void this.confirm
      .ask({
        titleKey: 'factory.treasuryTransfers.deleteTitle',
        messageKey: 'factory.treasuryTransfers.deleteMessage',
        color: 'error',
        action: () =>
          this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          type: 'error',
          message: this.transloco.translate('factory.treasuryTransfers.deleted'),
        });
        void this.router.navigate(['/treasury/transfers']);
      });
  }

  /** The other half of a reversal pair, when there is one. */
  protected openCounterpart(id: ObjectId): void {
    void this.router.navigate(['/treasury/transfers', id]);
  }

  protected openEntry(id: ObjectId): void {
    void this.router.navigate(['/accounting/journal'], {
      queryParams: { entry: id },
    });
  }
  /**
   * Prints this document.
   *
   * The page already holds the record, and `PrintingService` fetches it again
   * anyway — deliberately. One code path for all eight documents beats a
   * special case that is right until the day a detail page starts projecting
   * fewer fields than the printer needs.
   */
  protected printDoc(): void {
    const row = this.row();
    if (row) this.printing.printTransfer(row._id);
  }

}
