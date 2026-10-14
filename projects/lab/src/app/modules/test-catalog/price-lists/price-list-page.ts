import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  WritableSignal,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormsModule,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LangService, localize } from '@space/core-translate';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ScrollingModule } from '@angular/cdk/scrolling';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Icon,
  Option,
  SaControl,
  Select,
  Selection,
  ToastService,
} from '@space/ui';
import { map, of, switchMap } from 'rxjs';

import { PRICE_LIST_TYPES } from '../../../core/models/lis.enums';
import { LocalizedText, ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { PriceListsApi } from '../data-access/test-catalog.api';
import {
  PriceImportResult,
  PriceListItem,
  PriceListItemPayload,
  PriceListPayload,
  PriceListRow,
} from '../data-access/test-catalog.models';
import { PriceWorkbook } from './price-workbook';

/**
 * The prices behind the form.
 *
 * `FormStore` exposes the form, not the record: the `load` factory runs in the
 * provider, before the component exists, so what it learns about the list's
 * items is handed over on this holder — the same arrangement every other screen
 * with lines beside a form uses.
 */
interface PriceListHolder {
  items: WritableSignal<PriceListItem[]>;
}

const PRICE_LIST_HOLDER = new InjectionToken<PriceListHolder>('PRICE_LIST_HOLDER', {
  factory: () => ({ items: signal<PriceListItem[]>([]) }),
});

/** A price row as the grid draws it, whichever way it got there. */
interface PriceRow {
  testId: ObjectId;
  name: string;
  code: string;
  price: number;
  /** Switched off: the price is kept and nothing is charged from it. */
  hidden: boolean;
  /** Set on a row an import just changed: what it charged before. */
  was?: number | null;
  action?: 'added' | 'updated';
}

/**
 * One price list, on a page of its own — `/price-lists/new` and
 * `/price-lists/:id` (API guide section 5.4).
 *
 * ## Why a page and not a modal
 *
 * A list is a name and a few hundred prices. The prices are the work, and they
 * arrive as a spreadsheet: a dialog is the wrong container for a table that
 * scrolls, an import that reports what it did, and an explanation of how the
 * round trip works. The details are three fields at the top of the same page.
 *
 * ## The name is ONE field
 *
 * Every other record here is bilingual, and a price list is not: "قائمة
 * الشركات" is what the laboratory calls it and there is no second audience for
 * it. The stored shape is still `{ ar, en }` — invoices, visits and the portal
 * all read it through `| localized`, and changing that would be a migration for
 * nothing — so the one name is written to both. That is deliberate: the
 * CONTRACT stays bilingual, the screen stops pretending anyone wants to type a
 * price list's name twice.
 *
 * ## The table is `sa-table`
 *
 * It virtualises above `virtual_limit` rows, and a laboratory's catalogue is
 * 900 of them: the plain list this replaced rendered every row, and the tab
 * locked the page for seconds on a real list.
 */
@Component({
  selector: 'app-price-list-page',
  templateUrl: './price-list-page.html',
  styleUrl: './price-list-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    FormsModule,
    TranslocoDirective,
    RouterLink,
    HasPermDirective,
    MoneyPipe,
    Card,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Selection,
    ScrollingModule,
    Btn,
    Badge,
    Alert,
    Icon,
  ],
  providers: [
    provideFormStore<PriceListRow | null, PriceListRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          // One name, not a pair — see the class comment.
          name: fb.control('', Validators.required),
          type: fb.control<string>('standard', Validators.required),
          isDefault: fb.control(false),
        });
      },
      /** `paramMap`, not a snapshot: the router reuses this page between lists. */
      load: () => {
        const api = inject(PriceListsApi);
        const holder = inject(PRICE_LIST_HOLDER);
        return inject(ActivatedRoute).paramMap.pipe(
          map((params) => params.get('id')),
          switchMap((id) => (!id || id === 'new' ? of(null) : api.get(id))),
          map((row) => {
            holder.items.set(row?.items ?? []);
            return row;
          }),
        );
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              // Whichever half the laboratory typed: they are written the same,
              // but an older list may carry only one of them.
              name: row.name?.ar || row.name?.en || '',
              type: row.type,
              isDefault: row.isDefault,
            }
          : { id: null, name: '', type: 'standard', isDefault: false },
      submit: (value) => {
        const v = value as { id: ObjectId | null; name: string; type: PriceListPayload['type']; isDefault: boolean };
        const api = inject(PriceListsApi);
        const name = v.name.trim();
        // The one name in both languages: the contract is bilingual, the screen
        // is not. Nothing reads one half without falling back to the other.
        const body: PriceListPayload = {
          name: { ar: name, en: name } as LocalizedText,
          type: v.type,
          isDefault: v.isDefault,
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.priceLists.saved',
    }),
  ],
})
export class PriceListPage {
  protected readonly PERM = PERM;
  protected readonly types = PRICE_LIST_TYPES;

  protected readonly store = inject(FormStoreProvider) as FormStore<PriceListRow | null, PriceListRow>;
  protected readonly form = this.store.form;

  private readonly api = inject(PriceListsApi);
  private readonly workbook = inject(PriceWorkbook);
  private readonly langService = inject(LangService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly holder = inject(PRICE_LIST_HOLDER);

  /** `/price-lists/new` has no prices to show until it has been saved. */
  protected readonly listId = signal<ObjectId | null>(
    inject(ActivatedRoute).snapshot.paramMap.get('id') === 'new'
      ? null
      : inject(ActivatedRoute).snapshot.paramMap.get('id'),
  );
  protected readonly isNew = computed(() => !this.listId());

  /** Every price on the list. */
  protected readonly items = this.holder.items;

  /** The spreadsheet round trip. */
  protected readonly downloading = signal(false);
  protected readonly importing = signal(false);
  protected readonly howToOpen = signal(false);

  /**
   * What the last import did — and, while it is set, WHAT THE TABLE SHOWS.
   *
   * A file of 900 rows that changed four prices should show those four. The
   * whole list afterwards is the same wall of numbers it was before, and
   * whether the import worked has to be taken on trust; four rows with their
   * old price beside the new one can be read.
   */
  protected readonly result = signal<PriceImportResult | null>(null);

  /** Rows the last import changed, each with what it used to charge. */
  protected readonly changedRows = computed<PriceRow[]>(() => {
    const result = this.result();
    if (!result) return [];
    const named = new Map(
      (result.list?.items ?? []).map((item) => [this.testIdOf(item), item]),
    );
    return result.changed.map((change) => {
      const item = named.get(change.testId);
      return {
        testId: change.testId,
        name: this.nameOf(item) || change.testId,
        code: this.codeOf(item),
        price: change.price,
        hidden: item?.isActive === false,
        was: change.was,
        action: change.action,
      };
    });
  });

  /** All the list's prices, as the grid draws them. */
  protected readonly allRows = computed<PriceRow[]>(() =>
    this.items().map((item) => ({
      testId: this.testIdOf(item),
      name: this.nameOf(item) || this.testIdOf(item),
      code: this.codeOf(item),
      price: item.price,
      hidden: item.isActive === false,
    })),
  );

  /**
   * What the grid draws: after an import the rows it touched, otherwise the
   * whole list, narrowed by the search box.
   *
   * The search is over the rows already in hand rather than a request: the list
   * arrives whole (it is one document), and a laboratory looking for one test
   * among 900 should not wait for the server to say so.
   */
  protected readonly search = signal('');
  protected readonly rows = computed<PriceRow[]>(() => {
    const rows = this.result() ? this.changedRows() : this.allRows();
    const term = this.search().trim().toLowerCase();
    if (!term) return rows;
    return rows.filter(
      (row) => row.name.toLowerCase().includes(term) || row.code.toLowerCase().includes(term),
    );
  });

  /** The rows with a write in flight, by test id — one row at a time, not the page. */
  protected readonly saving = signal<Set<ObjectId>>(new Set());

  /** The row being added by hand: a test and its price. */
  protected readonly newTestId = signal<ObjectId | null>(null);
  protected readonly newPrice = signal<number | null>(null);
  protected readonly savingItem = signal(false);

  constructor() {
    // A new list becomes an existing one the moment it is saved, and its prices
    // tab has to open without the page being reloaded.
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((row) => {
      if (!row?._id) return;
      const wasNew = this.isNew();
      this.listId.set(row._id);
      this.holder.items.set(row.items ?? []);
      if (wasNew) void this.router.navigate(['/price-lists', row._id], { replaceUrl: true });
    });
  }

  // ----- the prices ---------------------------------------------------------

  protected testIdOf(item: PriceListItem | undefined): ObjectId {
    const test = item?.test;
    if (!test) return '';
    return typeof test === 'string' ? test : test._id;
  }

  private nameOf(item: PriceListItem | undefined): string {
    const test = item?.test;
    if (!test || typeof test === 'string') return '';
    return localize(test.name as never, this.langService.lang() as 'ar' | 'en');
  }

  private codeOf(item: PriceListItem | undefined): string {
    const test = item?.test;
    return !test || typeof test === 'string' ? '' : (test.code ?? '');
  }

  /** Upsert one test's price — the same endpoint adds and updates. */
  protected saveItem(): void {
    const id = this.listId();
    const testId = this.newTestId();
    const price = this.newPrice();
    if (!id || !testId || price === null || this.savingItem()) return;

    this.savingItem.set(true);
    this.api
      .upsertItem(id, { testId, price })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          this.items.set(row.items ?? []);
          this.newTestId.set(null);
          this.newPrice.set(null);
          this.savingItem.set(false);
          // A hand-added price is not part of the last import.
          this.result.set(null);
          this.toaster.show({
            message: this.transloco.translate('lis.priceLists.itemSaved'),
            icon: 'circle-check',
            type: 'success',
          });
        },
        error: () => this.savingItem.set(false),
      });
  }

  /**
   * One form control per row, kept for as long as the page is open.
   *
   * A real control rather than `[ngModel]` over a value the component computes,
   * for one reason: `FormControl.setValue` always writes through to the field,
   * and a BINDING does not. Angular diffs a binding against the value it last
   * bound, so putting a price back that the field already showed a moment ago —
   * a save the server refused, a cleared cell — changes nothing it can see, and
   * the field goes on holding a number the list does not charge.
   *
   * Keyed by the TEST, because the virtual viewport recycles the row's DOM: the
   * control has to follow the test, not the element.
   */
  private readonly controls = new Map<ObjectId, FormControl<number | null>>();

  protected controlFor(row: PriceRow): FormControl<number | null> {
    let control = this.controls.get(row.testId);
    if (!control) {
      control = new FormControl<number | null>(row.price);
      this.controls.set(row.testId, control);
    }
    return control;
  }

  /**
   * A price typed straight into its row, written when the field is left or
   * Enter is pressed.
   *
   * Only when the number actually CHANGED — a row tabbed through must not write —
   * and only when it is a price at all. Anything else puts the stored price back
   * in the field: a cell left holding a number the server never accepted is a
   * price the laboratory believes it has.
   */
  protected commitPrice(row: PriceRow): void {
    const id = this.listId();
    const control = this.controlFor(row);
    if (!id || this.saving().has(row.testId)) return;

    const typed = Number(control.value);
    if (control.value === null || !Number.isFinite(typed) || typed < 0) {
      control.setValue(row.price);
      return;
    }
    if (typed === row.price) return;

    this.write(row, { testId: row.testId, price: typed });
  }

  /**
   * Hide a price, or show it again.
   *
   * Hidden keeps the price and stops the list charging from it: a visit then
   * falls back to the test's own price. `isActive` is only ever sent from HERE —
   * a price edit leaves it alone, so editing cannot un-hide a row.
   */
  protected toggleHidden(row: PriceRow, hidden: boolean): void {
    const id = this.listId();
    if (!id || this.saving().has(row.testId)) return;
    this.write(row, { testId: row.testId, price: row.price, isActive: !hidden });
  }

  /** One item write, with the row marked busy and the list replaced by the answer. */
  private write(row: PriceRow, payload: PriceListItemPayload): void {
    const id = this.listId()!;
    this.saving.update((busy) => new Set(busy).add(row.testId));

    this.api
      .upsertItem(id, payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list) => {
          this.items.set(list.items ?? []);
          // The server's figure is the one the field should show, whatever was typed.
          const stored = (list.items ?? []).find((item) => this.testIdOf(item) === row.testId);
          if (stored) this.controlFor(row).setValue(stored.price);
          this.saving.update((busy) => {
            const next = new Set(busy);
            next.delete(row.testId);
            return next;
          });
          // An edited row is no longer part of what the import reported.
          this.result.set(null);
        },
        error: () => {
          // Back to the price the list still charges: see `commitPrice`.
          this.controlFor(row).setValue(row.price);
          this.saving.update((busy) => {
            const next = new Set(busy);
            next.delete(row.testId);
            return next;
          });
        },
      });
  }

  protected isSaving(row: PriceRow): boolean {
    return this.saving().has(row.testId);
  }

  /**
   * Keyed by the TEST, not by position: the virtual viewport recycles a row's
   * DOM as it scrolls, and keyed by index the input being typed into would be
   * handed to whichever test scrolled into its place.
   */
  protected readonly trackRow = (_index: number, row: PriceRow) => row.testId;

  protected removeItem(row: PriceRow): void {
    const id = this.listId();
    if (!id) return;
    this.api
      .removeItem(id, row.testId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.items.update((items) => items.filter((item) => this.testIdOf(item) !== row.testId));
        this.result.update((result) =>
          result ? { ...result, changed: result.changed.filter((c) => c.testId !== row.testId) } : null,
        );
      });
  }

  // ----- the spreadsheet ----------------------------------------------------

  /**
   * The price spreadsheet: every usable test, with what this list charges.
   *
   * Pricing a catalogue one dialog at a time is the thing nobody does, so the
   * file carries every test rather than only the priced ones, each with its id
   * in its own column. That id is what the import matches on: a name gets
   * renamed and a code gets retyped, and neither survives a spreadsheet.
   */
  protected downloadTemplate(): void {
    const id = this.listId();
    if (!id || this.downloading()) return;

    this.downloading.set(true);
    this.api
      .priceTemplate(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          const lang = this.langService.lang() === 'en' ? 'en' : 'ar';
          const fileName = (this.form.get('name')?.value as string) || 'price-list';
          void this.workbook
            .download(rows ?? [], lang, fileName)
            .finally(() => this.downloading.set(false));
        },
        error: () => this.downloading.set(false),
      });
  }

  /**
   * The edited spreadsheet, back.
   *
   * Read here and sent as prices, not uploaded as a file: the reading is the
   * part that can be wrong — a moved column, a deleted row, a blank cell — and
   * doing it in front of the person means the count they are shown is the count
   * that was actually sent. A row with an id and no number is left out rather
   * than priced at zero, which is the one mistake in this file that nobody
   * would notice until a patient was charged nothing.
   */
  protected async importFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    const id = this.listId();
    // The same file twice in a row must re-read, so the input is cleared either way.
    input.value = '';
    if (!file || !id || this.importing()) return;

    this.importing.set(true);
    let parsed;
    try {
      parsed = await this.workbook.read(file);
    } catch {
      this.failedImport('unreadable');
      return;
    }

    if (!parsed.items.length) {
      this.failedImport('nothing');
      return;
    }

    this.api
      .importItems(id, parsed.items)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.items.set(result.list?.items ?? []);
          this.importing.set(false);
          // Blank cells were never sent, so they are counted with the rows the
          // server could not place: both are "in the file, not in the list".
          this.result.set({ ...result, skipped: result.skipped, blank: parsed.blank });
          this.toaster.show({
            header: this.transloco.translate('lis.priceLists.import.done'),
            message: this.transloco.translate('lis.priceLists.import.summary', {
              updated: result.updated,
              added: result.added,
              skipped: result.skipped.length + parsed.blank,
            }),
            icon: 'circle-check',
            type: 'success',
          });
        },
        error: () => this.importing.set(false),
      });
  }

  private failedImport(reason: 'unreadable' | 'nothing'): void {
    this.importing.set(false);
    this.toaster.show({
      message: this.transloco.translate(`lis.priceLists.import.${reason}`),
      icon: 'circle-error',
      type: 'error',
    });
  }

  /** Back to the whole list after reading what an import changed. */
  protected showEverything(): void {
    this.result.set(null);
  }
}
