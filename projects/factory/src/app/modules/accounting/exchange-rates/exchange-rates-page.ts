import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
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
import { ExchangeRatesApi } from '../data-access/currency.api';
import { ExchangeRateRow } from '../data-access/currency.models';
import { ManualRateModal } from './manual-rate-modal';

/**
 * Exchange rates (`/accounting/exchange-rates`).
 *
 * ## Why a row shows its source and its type, not just a number
 *
 * A day has several true answers for "what is a dollar worth", and in Egypt they
 * differ by a wide margin: the central bank's published rate, what a bank will
 * actually sell at, and the parallel market. Showing only the figure would make
 * two correct rows look like a contradiction, so every row carries the authority
 * that said it and the kind of rate it is.
 *
 * A transaction defaults to the **official** rate; the others are there to be
 * chosen deliberately.
 *
 * ## An automatic row has no edit or delete button
 *
 * It is a record of what an authority published. Editing it would make the
 * installation disagree with the bank while still naming the bank as its source
 * — worse than having no rate, because the screen goes on claiming an authority
 * it no longer reflects. The server refuses it; the buttons are hidden so nobody
 * discovers that by being refused.
 *
 * The cure is a manual row for the same day, which is visibly somebody's own
 * number rather than the bank's.
 *
 * ## Sync reports failure as a result, not as an error
 *
 * This is an offline-first product. `sync` answers HTTP 200 with `ok: false`
 * when it cannot reach the provider, so the screen reads `ok` rather than
 * relying on the error channel — and turns a failure into "enter it manually",
 * which is a cure, instead of a red toast that offers nothing.
 */
@Component({
  selector: 'app-exchange-rates-page',
  templateUrl: './exchange-rates-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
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
    provideDataTable<ExchangeRateRow>({
      fetch: (query) => inject(ExchangeRatesApi).list(query),

      headerKeys: [
        { key: 'pair', labelKey: 'factory.exchangeRates.fields.pair', fixed: true },
        { key: 'rate', labelKey: 'factory.exchangeRates.fields.rate' },
        { key: 'date', labelKey: 'factory.exchangeRates.fields.date' },
        { key: 'source', labelKey: 'factory.exchangeRates.fields.source' },
        {
          key: 'sourceType',
          labelKey: 'factory.exchangeRates.fields.sourceType',
        },
        {
          key: 'isAutomatic',
          labelKey: 'factory.exchangeRates.fields.isAutomatic',
          hideable: true,
        },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.exchangeRates.searchPlaceholder' },
      filter: { active: true, columns: ['sourceType', 'baseCurrency'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.exchangeRates.emptyTitle',
          descriptionKey: 'factory.exchangeRates.emptyHint',
          actions: [
            {
              labelKey: 'factory.exchangeRates.syncFromCbe',
              icon: 'reload',
              variant: 'primary',
              perm: PERM.exchangeRatesSync,
              run: () => undefined,
            },
          ],
        },
        filtered: {
          titleKey: 'factory.exchangeRates.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ExchangeRatesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(ExchangeRatesApi);
  private readonly store = injectDataTable<ExchangeRateRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** True while a sync is in flight, so the button can say so. */
  protected readonly syncing = signal(false);

  /** Deep-linkable manual-rate modal: `?rate=new` or `?rate=<id>`. */
  protected readonly rateRoute = injectModalHost().bind({
    param: 'rate',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        ManualRateModal,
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
    this.rateRoute.open('new');
  }

  protected openRow(row: ExchangeRateRow): void {
    // An automatic row has nothing to edit — see the class note. Opening the
    // form for one would present fields the server will refuse.
    if (row.isAutomatic) return;
    this.rateRoute.open(row._id);
  }

  /**
   * Fetches USD → EGP from the Central Bank of Egypt.
   *
   * Hardcodes the pair deliberately: this is the button an accountant presses
   * every morning, and making them pick USD and CBE first would be friction on
   * the one path that is always the same. Any other pair goes through
   * "sync all", which reads whatever the factory has quoted before.
   */
  protected syncFromCbe(): void {
    if (this.syncing()) return;
    this.syncing.set(true);

    this.api
      .sync({ baseCurrency: 'USD', quoteCurrency: 'EGP', provider: 'CBE' })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.syncing.set(false);

          // `ok: false` arrives with HTTP 200 — a provider that cannot be
          // reached is expected here, not a server fault. So the result is read
          // rather than the error channel, and the message names the cure.
          if (!result.ok) {
            this.toaster.show({
              icon: 'warning',
              message: this.transloco.translate(
                'factory.exchangeRates.syncFailed',
              ),
              type: 'warning',
            });
            return;
          }

          this.toaster.show({
            icon: 'check',
            message: this.transloco.translate(
              result.created
                ? 'factory.exchangeRates.syncSuccess'
                : 'factory.exchangeRates.syncUnchanged',
              { rate: result.rate?.rate },
            ),
            type: 'success',
          });
          this.store.revalidate();
        },
        error: () => {
          // Reached only by a *bad request* — an unknown currency — since a
          // provider failure is a 200.
          this.syncing.set(false);
          this.toaster.show({
            icon: 'warning',
            message: this.transloco.translate(
              'factory.exchangeRates.syncFailed',
            ),
            type: 'error',
          });
        },
      });
  }

  /** Runs a full cycle over every pair the factory has ever quoted. */
  protected syncAll(): void {
    if (this.syncing()) return;
    this.syncing.set(true);

    this.api
      .syncAll()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.syncing.set(false);
          this.toaster.show({
            icon: 'check',
            message: this.transloco.translate(
              'factory.exchangeRates.syncAllDone',
              { created: result.created, failed: result.failed },
            ),
            type: 'success',
          });
          this.store.revalidate();
        },
        error: () => {
          this.syncing.set(false);
          this.toaster.show({
            icon: 'warning',
            message: this.transloco.translate(
              'factory.exchangeRates.syncFailed',
            ),
            type: 'error',
          });
        },
      });
  }

  protected remove(row: ExchangeRateRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.exchangeRates.deleteTitle',
        messageKey: 'factory.exchangeRates.deleteMessage',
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
          message: this.transloco.translate(
            'factory.exchangeRates.deleted',
          ),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
