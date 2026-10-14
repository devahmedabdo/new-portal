import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormArray,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { of, tap } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import {
  Alert,
  Btn,
  Datepicker,
  Option,
  SaControl,
  Select,
  TooltipDirective,
} from '@space/ui';
import { DecimalPipe } from '@angular/common';

import { ObjectId } from '../../../core/models/erp.models';
import { AccountsApi, JournalEntriesApi } from '../data-access/accounting.api';
import { CurrenciesApi, ExchangeRatesApi } from '../data-access/currency.api';
import { CurrencyRow, toBaseAmount } from '../data-access/currency.models';
import {
  AccountLookup,
  JournalEntryPayload,
  JournalEntryRow,
  JournalLinePayload,
  round2,
  toApiDate,
} from '../data-access/accounting.models';

interface EntryModalData {
  value: string;
}

/** `YYYY-MM-DD` for today, which is what a `type="date"` input wants. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** One line's controls. Shared, because `form()` and `load()` both build them. */
function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    accountId: fb.control('', Validators.required),
    debit: fb.control<number | string>(''),
    credit: fb.control<number | string>(''),
    description: fb.control(''),
  });
}

/**
 * Lets `load` reach the lines array before the loaded value is patched in.
 *
 * `FormArray.patchValue` **ignores values past the end of the array**, so an
 * entry with four lines loaded into a two-control array would silently lose two
 * of them — and an accountant would open a voucher missing half its money. The
 * store offers no after-load hook, and `toForm` does not run in an injection
 * context, so the array is grown inside `load`'s own `tap`: that runs in the
 * page injection context, and it runs before the patch.
 */
interface LinesHolder {
  array: FormArray<FormGroup> | null;
}

const LINES_HOLDER = new InjectionToken<LinesHolder>('journal-lines-holder');

/**
 * Write or edit a journal entry — **drafts only**.
 *
 * ## Two columns, one of them empty on every line
 *
 * Debit and credit are separate inputs, and typing in one clears the other. A
 * single signed amount would be shorter and is how this is usually got wrong: it
 * makes "minus five hundred on the debit side" expressible, which is not a thing
 * in bookkeeping, and it hides the property the whole screen exists to show —
 * that the two column totals must match. The server refuses a line carrying
 * both, so clearing the other field is the UI honouring a rule rather than
 * inventing one.
 *
 * ## The difference is shown live, and it never blocks *Save*
 *
 * A draft is allowed to be unbalanced: refusing to save half-finished work
 * pushes people into spreadsheets. So the footer shows the running difference,
 * and it is *Post* that an imbalance blocks — which is exactly the server's own
 * rule, and the reason `POST /journal-entries` accepts what `:id/post` refuses.
 *
 * ## The account picker is the lookup, unfiltered by this screen
 *
 * `GET /accounts/lookup` already returns leaf, active accounts only — precisely
 * what a line may reference. Re-filtering it here would be a second definition
 * of postable, and the one that goes stale.
 */
@Component({
  selector: 'app-journal-entry-form-modal',
  templateUrl: './journal-entry-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    DecimalPipe,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Datepicker,
    Select,
    Option,
    Btn,
    Alert,
    TooltipDirective,
  ],
  providers: [
    { provide: LINES_HOLDER, useFactory: (): LinesHolder => ({ array: null }) },
    provideFormStore<JournalEntryRow | null, JournalEntryRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          id: fb.control<ObjectId | null>(null),
          date: fb.control(today(), Validators.required),
          description: fb.control('', Validators.required),
          reference: fb.control(''),
          notes: fb.control(''),
          /*
           * Empty means the base currency, which is the ordinary case. The
           * server then stores no currency fields at all, which is what leaves
           * every entry already posted untouched.
           */
          currencyCode: fb.control(''),
          /*
           * An override. Left blank, the server resolves the stored rate for
           * the entry's date and REFUSES if there is none — a named refusal
           * with two cures, never a silent 1.
           */
          exchangeRate: fb.control<number | string>(''),
          // Two empty lines to start: an entry needs at least two, and an
          // editor that opens with one teaches the wrong shape.
          lines: fb.array([lineGroup(fb), lineGroup(fb)]),
        });

        inject(LINES_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      load: () => {
        const { value } = inject<EntryModalData>(DIALOG_DATA);
        if (value === 'new') return of(null);

        const fb = inject(NonNullableFormBuilder);
        const holder = inject(LINES_HOLDER);

        return inject(JournalEntriesApi)
          .get(value)
          .pipe(
            tap((row) => {
              // Grown before the patch — see the note on `LinesHolder`.
              const needed = Math.max(row.lines?.length ?? 0, 2);
              const array = holder.array;
              if (!array) return;
              while (array.length < needed) array.push(lineGroup(fb));
              while (array.length > needed) array.removeAt(array.length - 1);
            }),
          );
      },
      // No `inject()` in here: `toForm` is not run inside an injection context.
      toForm: (row) =>
        row
          ? {
              id: row._id,
              date: toApiDate(row.date) ?? today(),
              description: row.description,
              reference: row.reference ?? '',
              notes: row.notes ?? '',
              currencyCode: row.currencyCode ?? '',
              exchangeRate: row.exchangeRate ?? '',
              lines: (row.lines ?? []).map((entryLine) => ({
                accountId: String(entryLine.accountId),
                /*
                 * The FOREIGN figure is what goes back in the editor, because
                 * that is what the user typed and what the server expects on
                 * the way back in. Loading `debit` — the converted amount —
                 * would re-convert an already-converted figure on the next
                 * save, multiplying the entry by the rate a second time.
                 *
                 * Blank, not zero: a zero in the other column would read as an
                 * amount somebody typed.
                 */
                /*
                 * `||`, not `??`. A line always carries exactly one side, so
                 * the other is 0 — and `??` passes a 0 straight through, which
                 * renders as a zero somebody appears to have typed. That is the
                 * regression the lines spec caught the first time this was
                 * written with `??`.
                 */
                debit: entryLine.foreignDebit || entryLine.debit || '',
                credit: entryLine.foreignCredit || entryLine.credit || '',
                description: entryLine.description ?? '',
              })),
            }
          : {
              id: null,
              date: today(),
              description: '',
              reference: '',
              notes: '',
              currencyCode: '',
              exchangeRate: '',
            },
      submit: (value) => {
        const v = value as {
          id: ObjectId | null;
          date: string;
          description: string;
          reference: string;
          notes: string;
          currencyCode: string;
          exchangeRate: number | string;
          lines: {
            accountId: string;
            debit: number | string;
            credit: number | string;
            description: string;
          }[];
        };
        const api = inject(JournalEntriesApi);

        const lines: JournalLinePayload[] = (v.lines ?? [])
          // A row the user added and never filled is dropped rather than sent as
          // a line with no account, which the server would refuse.
          .filter((line) => line.accountId)
          .map((line) => {
            const debit = Number(line.debit) || 0;
            const credit = Number(line.credit) || 0;
            return {
              accountId: line.accountId,
              ...(debit ? { debit: round2(debit) } : {}),
              ...(credit ? { credit: round2(credit) } : {}),
              ...(line.description?.trim()
                ? { description: line.description.trim() }
                : {}),
            };
          });

        const body: JournalEntryPayload = {
          date: v.date,
          description: v.description.trim(),
          lines,
        };
        if (v.reference?.trim()) body.reference = v.reference.trim();
        if (v.notes?.trim()) body.notes = v.notes.trim();

        // Omitted rather than sent empty, so the server's "this is a
        // base-currency entry" path actually runs and no currency fields are
        // stored.
        if (v.currencyCode?.trim()) {
          body.currencyCode = v.currencyCode.trim().toUpperCase();
          const override = Number(v.exchangeRate);
          if (Number.isFinite(override) && override > 0) {
            body.exchangeRate = override;
          }
        }

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.journal.saved',
      embedded: true,
    }),
  ],
})
export class JournalEntryFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    JournalEntryRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<EntryModalData>(DIALOG_DATA).value === 'new';

  protected readonly accounts = signal<AccountLookup[]>([]);

  /** Active currencies, for the picker. */
  protected readonly currencies = signal<CurrencyRow[]>([]);

  /** The rate resolved for the chosen currency and date, or a stated failure. */
  protected readonly rateState = signal<
    | { kind: 'none' }
    | { kind: 'loading' }
    | { kind: 'ok'; rate: number; source: string; sourceType: string; date: string }
    | { kind: 'missing' }
  >({ kind: 'none' });

  /** The books' own currency — what an empty picker means. */
  protected readonly baseCode = computed(
    () => this.currencies().find((row) => row.isBaseCurrency)?.code ?? '',
  );

  protected readonly foreignCurrencies = computed(() =>
    this.currencies().filter((row) => !row.isBaseCurrency),
  );

  /** Mirrors the line values so the totals can be a `computed`. */
  private readonly lineValues = signal<
    { debit: number | string; credit: number | string }[]
  >([]);

  private readonly transloco = inject(TranslocoService);
  private readonly accountsApi = inject(AccountsApi);
  private readonly currenciesApi = inject(CurrenciesApi);
  private readonly ratesApi = inject(ExchangeRatesApi);

  /** The last (currency, date) a rate was fetched for — see `refreshRate`. */
  private lastRateKey = '';
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(NonNullableFormBuilder);

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }

  /**
   * The two column totals and their difference — the whole point of the footer.
   *
   * Rounded to two places before comparing: `0.1 + 0.2 !== 0.3`, and an entry
   * off by a billionth would read as unbalanced and refuse to post for no reason
   * a user can see.
   */
  protected readonly totals = computed(() => {
    const rows = this.lineValues();
    const debit = round2(
      rows.reduce((sum, row) => sum + (Number(row.debit) || 0), 0),
    );
    const credit = round2(
      rows.reduce((sum, row) => sum + (Number(row.credit) || 0), 0),
    );
    return { debit, credit, difference: round2(debit - credit) };
  });

  protected readonly balanced = computed(
    () => this.totals().difference === 0 && this.totals().debit > 0,
  );

  /**
   * The resolved rate as one readable line, or null.
   *
   * Assembled here rather than in the template because the template has no
   * narrowing over a discriminated union, and reading `.rate` off a state that
   * might be 'missing' is exactly the kind of thing that compiles and then
   * renders "undefined" at somebody.
   */
  protected readonly rateSummary = computed(() => {
    const state = this.rateState();
    if (state.kind !== 'ok') return null;
    return this.transloco.translate('factory.journal.rateResolved', {
      rate: state.rate,
      source: state.source,
    });
  });

  /** True when the entry is in a currency other than the books' own. */
  protected readonly isForeign = computed(() => {
    const chosen = String(this.form.get('currencyCode')?.value ?? '').trim();
    return !!chosen && chosen.toUpperCase() !== this.baseCode();
  });

  /**
   * The rate the entry will actually be converted at.
   *
   * A typed override wins, exactly as it does on the server. Zero when nothing
   * is available, which is what makes the preview say so instead of showing a
   * plausible figure.
   */
  protected readonly effectiveRate = computed(() => {
    const typed = Number(this.form.get('exchangeRate')?.value);
    if (Number.isFinite(typed) && typed > 0) return typed;
    const state = this.rateState();
    return state.kind === 'ok' ? state.rate : 0;
  });

  /**
   * What the entry will be worth in the books — the number that is actually
   * posted.
   *
   * Shown beside the typed total because a voucher for 1,000 USD lands in the
   * ledger as 51,111 EGP, and an accountant who cannot see that figure before
   * saving cannot check it. Uses `toBaseAmount`, which mirrors the server's
   * rounding — computing it differently here would make the screen contradict
   * the document it just saved.
   */
  protected readonly baseTotal = computed(() => {
    const rate = this.effectiveRate();
    if (!this.isForeign() || rate <= 0) return null;
    return toBaseAmount(this.totals().debit, rate);
  });

  constructor() {
    this.accountsApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.accounts.set(rows));

    this.currenciesApi
      .active()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.currencies.set(rows));

    // The rate depends on BOTH the currency and the date — a voucher back-dated
    // to last month must price at last month's rate, not today's.
    this.form
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refreshRate());

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncTotals());
    this.syncTotals();

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }

  /**
   * Asks the server what rate this entry would use.
   *
   * Deliberately the **same endpoint the server posts with**, so the figure on
   * the screen and the figure that lands in the ledger cannot disagree. It reads
   * a stored rate and never the network, so it is cheap and works offline.
   *
   * A miss sets `missing` rather than falling back to 1 or to the last rate
   * seen. That is the whole offline story: the form then offers "sync it, or
   * type one", and never prices a voucher at a number nobody chose.
   */
  private refreshRate(): void {
    const code = String(this.form.get('currencyCode')?.value ?? '')
      .trim()
      .toUpperCase();
    const date = String(this.form.get('date')?.value ?? '');

    if (!code || code === this.baseCode()) {
      this.rateState.set({ kind: 'none' });
      return;
    }

    const key = code + '|' + date;
    // Guards the valueChanges firehose: every keystroke in the description
    // would otherwise re-ask for a rate that cannot have changed.
    if (key === this.lastRateKey) return;
    this.lastRateKey = key;

    this.rateState.set({ kind: 'loading' });
    this.ratesApi
      .forTransaction(code, date || undefined)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (resolved) =>
          this.rateState.set({
            kind: 'ok',
            rate: resolved.rate,
            source: resolved.source,
            sourceType: resolved.sourceType,
            date: resolved.date,
          }),
        // `exchangeRateUnavailable` — a named refusal, not a failure to hide.
        error: () => this.rateState.set({ kind: 'missing' }),
      });
  }

  protected addLine(): void {
    this.lines.push(lineGroup(this.fb));
  }

  /** Never below two: an entry with one line cannot balance. */
  protected removeLine(index: number): void {
    if (this.lines.length <= 2) return;
    this.lines.removeAt(index);
  }

  /**
   * Exactly one side per line.
   *
   * Typing a debit clears the credit and the other way round, because a line
   * carrying both is not a smaller net movement — it is an author who meant one
   * of the two, and the server refuses to guess which.
   */
  protected onSideEntered(index: number, side: 'debit' | 'credit'): void {
    const group = this.lines.at(index);
    if (!group) return;

    const other = side === 'debit' ? 'credit' : 'debit';
    const value = Number(group.get(side)?.value) || 0;
    if (value && group.get(other)?.value) {
      group.get(other)?.setValue('');
    }
  }

  /**
   * Fill this line with whatever it takes to balance the entry.
   *
   * The one convenience worth having here: a two-line entry is the overwhelming
   * case, and typing the same figure twice is where a typo becomes an entry that
   * will not post.
   *
   * The gap is measured **excluding this line**, not from the entry's running
   * difference. Using the running difference was the first version and it was
   * wrong whenever the line already carried an amount: with 1,000 debit against
   * 250 credit the difference is 750, and writing 750 over the existing 250
   * leaves the entry 250 out — the exact figure it was supposed to close.
   * `journal-entry-lines.spec.ts` pins it.
   */
  protected balanceLine(index: number): void {
    const group = this.lines.at(index);
    if (!group) return;

    const rows = this.lineValues();
    const others = rows.reduce<{ debit: number; credit: number }>(
      (acc, row, at) =>
        at === index
          ? acc
          : {
              debit: acc.debit + (Number(row.debit) || 0),
              credit: acc.credit + (Number(row.credit) || 0),
            },
      { debit: 0, credit: 0 },
    );

    const gap = round2(others.debit - others.credit);

    // Everything else already balances, so this line belongs at nothing rather
    // than at some amount that would unbalance it.
    if (!gap) {
      group.patchValue({ debit: '', credit: '' });
      return;
    }

    // The rest of the entry is debit-heavy, so this line closes it on the
    // credit side — and the other way round.
    if (gap > 0) group.patchValue({ debit: '', credit: gap });
    else group.patchValue({ debit: -gap, credit: '' });
  }

  private syncTotals(): void {
    this.lineValues.set(
      this.lines.controls.map((group) => ({
        debit: (group.get('debit')?.value as number | string) ?? '',
        credit: (group.get('credit')?.value as number | string) ?? '',
      })),
    );
  }
}
