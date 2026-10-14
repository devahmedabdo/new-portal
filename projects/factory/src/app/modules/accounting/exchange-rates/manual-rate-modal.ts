import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { toApiDate } from '../data-access/accounting.models';
import { CurrenciesApi, ExchangeRatesApi } from '../data-access/currency.api';
import {
  CurrencyRow,
  ExchangeRateRow,
  ExchangeRateSourceType,
  ManualRatePayload,
} from '../data-access/currency.models';

interface RateModalData {
  value: string;
}

interface RateFormValue {
  id: ObjectId | null;
  baseCurrency: string;
  quoteCurrency: string;
  rate: number | string;
  date: string;
  sourceType: ExchangeRateSourceType | '';
  source: string;
  notes: string;
}

/**
 * Enter or correct a rate by hand.
 *
 * ## Only a hand-entered rate reaches this form
 *
 * An automatic row is a record of what an authority published; the server
 * refuses to edit it, and the list hides the button. So this form never has to
 * render a read-only automatic row — if one ever arrives here it is a bug in the
 * caller, not a state to design for.
 *
 * ## The pair, the date and the source are READ-ONLY on an edit
 *
 * Together they **are** the row's uniqueness key. Moving a rate onto another
 * day's key is indistinguishable from creating a duplicate, and the server
 * strips all four on a PATCH. Read-only rather than hidden, so the user can see
 * which row they are editing; read-only rather than `disable()`d, because a
 * disabled control drops out of the form value entirely — the same call the
 * fiscal-year form makes for `year`.
 *
 * ## `sourceType` is offered even on a manual entry
 *
 * "The bank sold us dollars at 53.40 this morning" is a hand-entered
 * `bank_sell` rate, and flattening every typed rate to `manual` would lose the
 * one thing that makes it comparable with tomorrow's. `manual` is the default
 * because most typed rates are somebody's own figure with no authority behind
 * them.
 */
@Component({
  selector: 'app-manual-rate-modal',
  templateUrl: './manual-rate-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Datepicker,
    Select,
    Option,
    Alert,
  ],
  providers: [
    provideFormStore<ExchangeRateRow | null, ExchangeRateRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          baseCurrency: fb.control('', Validators.required),
          quoteCurrency: fb.control(''),
          // `min` is exclusive of zero by using a tiny floor rather than
          // `min(0)`: a rate of zero balances perfectly and makes every foreign
          // amount worth nothing, which is the kind of wrong that survives
          // review. The server refuses it too.
          rate: fb.control<number | string>('', [
            Validators.required,
            Validators.min(0.000001),
          ]),
          date: fb.control(new Date().toISOString().slice(0, 10), Validators.required),
          sourceType: fb.control<ExchangeRateSourceType | ''>('manual'),
          source: fb.control(''),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<RateModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(ExchangeRatesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              baseCurrency: row.baseCurrency,
              quoteCurrency: row.quoteCurrency,
              rate: row.rate,
              date: toApiDate(row.date) ?? '',
              sourceType: row.sourceType,
              source: row.source,
              notes: row.notes ?? '',
            }
          : {
              id: null,
              baseCurrency: '',
              quoteCurrency: '',
              rate: '',
              date: new Date().toISOString().slice(0, 10),
              sourceType: 'manual' as const,
              source: '',
              notes: '',
            },
      submit: (value) => {
        const v = value as unknown as RateFormValue;
        const api = inject(ExchangeRatesApi);

        // An edit may only move the rate and the note — everything else is the
        // uniqueness key, and the server strips it anyway.
        if (v.id) {
          return api.update(v.id, {
            rate: Number(v.rate),
            ...(v.notes?.trim() ? { notes: v.notes.trim() } : {}),
          });
        }

        const body: ManualRatePayload = {
          baseCurrency: v.baseCurrency.trim().toUpperCase(),
          rate: Number(v.rate),
          date: v.date,
        };
        // Omitted rather than sent empty, so the server's "quote against the
        // base currency" default actually happens.
        if (v.quoteCurrency?.trim()) {
          body.quoteCurrency = v.quoteCurrency.trim().toUpperCase();
        }
        if (v.sourceType) body.sourceType = v.sourceType;
        if (v.source?.trim()) body.source = v.source.trim();
        if (v.notes?.trim()) body.notes = v.notes.trim();

        return api.createManual(body);
      },
      successToastKey: 'factory.exchangeRates.saved',
      embedded: true,
    }),
  ],
})
export class ManualRateModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    ExchangeRateRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<RateModalData>(DIALOG_DATA).value === 'new';

  private readonly currencies = inject(CurrenciesApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * The currency picker's options.
   *
   * `active()` rather than `lookup()`: there are a handful of currencies, so a
   * search box and a 50-row cap would be friction for nothing, and the row
   * carries `isBaseCurrency` — which is what lets the form warn that a rate
   * against the base currency is meaningless before the server refuses it.
   */
  protected readonly currencies_ = signal<CurrencyRow[]>([]);

  /**
   * The currencies that can be the BASE of a rate — everything but the
   * functional currency itself.
   *
   * A currency's rate against itself is 1 by definition, and storing a row for
   * it would sit in front of the identity shortcut every ordinary EGP document
   * relies on. Filtering here means the user never picks a combination the
   * server is going to refuse.
   */
  protected readonly quotableCurrencies = computed(() =>
    this.currencies_().filter((row) => !row.isBaseCurrency),
  );

  /** The functional currency, shown as the fixed quote side. */
  protected readonly baseCurrency = computed(
    () => this.currencies_().find((row) => row.isBaseCurrency)?.code ?? '',
  );

  constructor() {
    this.currencies
      .active()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.currencies_.set(rows));

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
