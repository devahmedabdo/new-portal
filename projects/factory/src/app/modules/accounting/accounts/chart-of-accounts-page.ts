import { DatePipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LangService, LocalizedPipe, localize } from '@space/core-translate';
import { StorageService } from '@space/core-storage';
import {
  ConfirmService,
  injectModalHost,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Color,
  Datepicker,
  Icon,
  Kpi,
  Loading,
  Option,
  Popup,
  SaControl,
  Select,
  Selection,
  ToastService,
  Tone,
  TooltipDirective,
  BtnsGroup
} from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { Toolbar } from '@space/ui-entity';

import { CHART_SEARCH, provideChartSearch } from './chart-search-adapter';
import { PERM } from '../../../core/permissions/perm-keys';
import { AccountsApi } from '../data-access/accounting.api';
import {
  ACCOUNT_TYPES,
  AccountLookup,
  AccountRow,
  AccountType,
  CHART_DEPTHS,
  ChartNode,
  ChartResponse,
  normalBalanceOf,
} from '../data-access/accounting.models';
import { AccountFormModal } from './account-form-modal';

/** One rendered row: the node, its indent, and what the chevron should do. */
interface ChartRow {
  node: ChartNode;
  level: number;
  expanded: boolean;
  loading: boolean;
}

/** The account type, as a colour and an icon. Five types, five hues. */
const TYPE_COLOR: Record<AccountType, Color> = {
  asset: 'secondary',
  liability: 'success',
  equity: 'warning',
  revenue: 'primary',
  expense: 'error',
};

const TYPE_ICON: Record<AccountType, string> = {
  asset: 'bank',
  liability: 'wallet',
  equity: 'users',
  revenue: 'trending-down',
  expense: 'trending-up',
};

const HIDE_BALANCE_KEY = 'coa-hide-balance';
const SHOW_DESCRIPTION_KEY = 'coa-show-description';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * The chart of accounts (`/accounting/accounts`).
 *
 * ## The server serves the level being looked at
 *
 * A real chart runs to a few hundred accounts, so this screen never holds all of
 * them. `GET /accounts/chart` returns the roots; the level pills are
 * `depth=1|2|3`, each **one request that replaces the loaded set** rather than a
 * client-side expand-everything; and each chevron is one `parentId` call spliced
 * into that node and then kept, so collapsing and re-expanding is free.
 *
 * `childrenCount` is the account's real number of children whatever the response
 * loaded, which is what makes a chevron safe to draw: a non-zero count beside an
 * empty `children` means "there is more".
 *
 * ## It is a ruled grid, not cards and not a `<table>`
 *
 * Code · name (indented, with guide lines) · group-or-postable · nature · the
 * balance in a debit or a credit column. One CSS grid track is shared by the
 * rows and the notice band so nothing drifts between them, and every numeric
 * cell is tabular — a column of digits that does not align is the one thing this
 * layout exists to prevent.
 *
 * ## Debit-positive balances, and the nature check
 *
 * The server sends one signed figure per account, debit-positive, already rolled
 * up over the subtree: a negative one is a credit balance and belongs in the
 * credit column as `abs()`. A zero shows in the account's **own** nature column
 * and a dash in the other, so an untouched account still reads as what it is.
 * A balance sitting on the wrong side of its nature — a credit on an asset —
 * gets a warning mark, because that is usually a posting mistake rather than an
 * overdraft.
 *
 * ## Balances are masked by default
 *
 * `hideBalance` is on until turned off, and a row can be revealed on its own.
 * Both it and the description toggle persist, because they are how a particular
 * person reads this screen rather than a property of the data.
 *
 * ## What this screen deliberately does not do
 *
 * No movement over a range — that is the trial balance and the account ledger,
 * and the row links there. No status filter: every node reports `isActive` and
 * retired accounts are styled, not hidden. The chart endpoint takes no search
 * term, so the box matches the cached lookup and picking a result **reveals** it
 * in place through `revealId` — one call, rather than a chevron request per
 * ancestor.
 */
@Component({
  selector: 'app-chart-of-accounts-page',
  templateUrl: './chart-of-accounts-page.html',
  styleUrl: './chart-of-accounts-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Toolbar,
    ReactiveFormsModule,
    TranslocoDirective,
    RouterLink,
    DatePipe,
    DecimalPipe,
    LocalizedPipe,
    HasPermDirective,
    TooltipDirective,
    SaControl,
    Datepicker,
    Select,
    Option,
    Selection,
    Popup,
    Btn,
    BtnsGroup,
    Icon,
    Kpi,
    Badge,
    Tone,
    Alert,
    Loading,
  ],
  providers: [
    ...provideModal(),
    // The toolbar's own search box, on a page with no data table. See the
    // adapter for why this screen cannot just declare `provideDataTable`.
    ...provideChartSearch('factory.accounts.searchPlaceholder'),
  ],
})
export class ChartOfAccountsPage {
  protected readonly PERM = PERM;
  protected readonly types = ACCOUNT_TYPES;
  protected readonly depths = CHART_DEPTHS;
  protected readonly typeColor = TYPE_COLOR;
  protected readonly typeIcon = TYPE_ICON;

  protected readonly nodes = signal<ChartNode[]>([]);
  protected readonly summary = signal<ChartResponse['summary']>(null);
  protected readonly asOfDate = signal<string>(todayIso());
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly depth = signal(1);

  /** Nodes the user closed by hand, and nodes whose children are in flight. */
  private readonly collapsed = signal<ReadonlySet<ObjectId>>(new Set());
  private readonly fetching = signal<ReadonlySet<ObjectId>>(new Set());

  /** Balances stay masked until asked for — globally, then per row. */
  protected readonly hideBalance = signal(true);
  protected readonly revealedRows = signal<ReadonlySet<ObjectId>>(new Set());
  /** A description is read once during setup and is noise on every later scan. */
  protected readonly showDescription = signal(false);

  /** The toolbar's search term, written by `SearchItem` through the adapter. */
  private readonly searchHost = inject(CHART_SEARCH);
  private readonly searchTerm = this.searchHost.search;

  /** The cached code/name list the search box matches against. */
  private readonly lookup = signal<AccountLookup[]>([]);
  protected readonly searchKey = signal('');
  protected readonly searchResults = signal<AccountLookup[]>([]);
  /** The account pulled up out of the search box, revealed in place. */
  protected readonly focus = signal<AccountLookup | null>(null);

  private readonly api = inject(AccountsApi);
  private readonly lang = inject(LangService);
  private readonly storage = inject(StorageService);
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(NonNullableFormBuilder);

  /**
   * The filters the endpoint takes.
   *
   * Applied on **Apply**, not on every keystroke: each one is a fresh server
   * load, and a date picker that refetched on every digit would fire four
   * requests to change one year.
   */
  protected readonly filters = this.fb.group({
    asOfDate: '',
    accountType: [[] as string[]],
    hideZero: false,
  });


  /**
   * How this person reads the screen, as controls rather than click handlers.
   *
   * `sa-selection` is a ControlValueAccessor with no output of its own, so a
   * `(changed)` binding on it is a DOM event listener for an event that never
   * fires — the toggles would have looked fine and done nothing.
   */
  protected readonly display = this.fb.group({
    hideBalance: true,
    showDescription: false,
  });

  protected readonly filtersUsed = computed(() => {
    const value = this.filters.getRawValue();
    return !!value.asOfDate || !!value.accountType.length || value.hideZero;
  });

  /** The tree flattened for rendering, minus anything under a closed node. */
  protected readonly rows = computed<ChartRow[]>(() =>
    this.flatten(this.nodes(), 0),
  );

  constructor() {
    const hidden = this.storage.get<boolean>(HIDE_BALANCE_KEY) ?? true;
    const described = this.storage.get<boolean>(SHOW_DESCRIPTION_KEY) ?? false;
    this.hideBalance.set(hidden);
    this.showDescription.set(described);
    this.display.setValue(
      { hideBalance: hidden, showDescription: described },
      { emitEvent: false },
    );

    this.display.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        this.toggleHideBalance(value.hideBalance ?? true);
        this.toggleShowDescription(value.showDescription ?? false);
      });

    this.api
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.lookup.set(rows));

    /*
     * The term comes from the TOOLBAR's box now, already debounced at 350ms.
     *
     * An `effect` rather than a subscription because the adapter hands over a
     * signal — and `runSearch` writes signals of its own, which is exactly what
     * an effect is for in a zoneless app.
     */
    effect(() => this.runSearch(this.searchTerm()));

    this.load();
  }

  // ── loading ───────────────────────────────────────────────────

  /** A fresh load, replacing everything. */
  protected load(revealId?: ObjectId): void {
    const { asOfDate, accountType, hideZero } = this.filters.getRawValue();

    this.loading.set(true);
    this.api
      .chart({
        depth: this.depth(),
        asOfDate: asOfDate || undefined,
        accountType: accountType.length ? accountType.join(',') : undefined,
        hideZero,
        revealId,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.nodes.set(response.accounts);
          // Kept on an expand call, replaced here: `summary` is null unless this
          // was a first load, and the strip must not blank out.
          if (response.summary) this.summary.set(response.summary);
          this.asOfDate.set(response.asOfDate);
          this.collapsed.set(new Set());
          this.loadFailed.set(false);
          this.loading.set(false);
        },
        error: () => {
          this.loadFailed.set(true);
          this.loading.set(false);
        },
      });
  }

  /** One pill, one request. Not a client-side expand of everything. */
  protected setDepth(depth: number): void {
    if (this.depth() === depth || this.loading()) return;
    this.depth.set(depth);
    this.load(this.focus()?._id);
  }

  protected applyFilters(): void {
    this.load(this.focus()?._id);
  }

  protected resetFilters(): void {
    this.filters.setValue({ asOfDate: '', accountType: [], hideZero: false });
    this.load(this.focus()?._id);
  }

  // ── expanding ─────────────────────────────────────────────────

  /**
   * Expand or collapse one node.
   *
   * The children are fetched once and kept on the node, so collapsing and
   * re-expanding costs nothing — the difference between a chart that feels
   * instant and one that hits the network on every chevron.
   */
  protected toggle(row: ChartRow): void {
    if (!row.node.childrenCount || row.loading) return;
    const id = row.node._id;

    if (row.expanded) {
      this.collapsed.set(new Set([...this.collapsed(), id]));
      return;
    }

    if (row.node.children.length) {
      this.uncollapse(id);
      return;
    }

    this.fetching.set(new Set([...this.fetching(), id]));
    this.api
      .chart({
        parentId: id,
        depth: 1,
        asOfDate: this.filters.getRawValue().asOfDate || undefined,
        hideZero: this.filters.getRawValue().hideZero,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.nodes.set(this.splice(this.nodes(), id, response.accounts));
          this.uncollapse(id);
          this.stopFetching(id);
        },
        error: () => this.stopFetching(id),
      });
  }

  // ── the search box ────────────────────────────────────────────

  /**
   * The chart endpoint takes no search term, so this matches the cached
   * code/name list. A single hit needs no picking step.
   */
  private runSearch(key: string): void {
    this.searchKey.set(key);

    if (!key.trim()) {
      this.searchResults.set([]);
      if (this.focus()) this.clearFocus();
      return;
    }

    const needle = key.trim().toLowerCase();
    const hits = this.lookup().filter((row) =>
      `${row.code} ${localize(row.name, this.lang.lang())}`
        .toLowerCase()
        .includes(needle),
    );

    if (hits.length === 1) {
      this.searchResults.set([]);
      this.focusAccount(hits[0]);
      return;
    }
    this.searchResults.set(hits.slice(0, 20));
  }

  /** Picked out of the results: reveal that branch in place. */
  protected focusAccount(row: AccountLookup): void {
    this.focus.set(row);
    this.searchResults.set([]);
    this.load(row._id);
  }

  /**
   * Clear the term the RESULTS list was built from.
   *
   * The toolbar's box owns the input, so this clears the shared term and the
   * box follows — it renders `currentQuery().search`. Reaching into the input
   * element instead would leave the two disagreeing.
   */
  protected clearSearch(): void {
    this.searchHost.setSearch('');
  }

  private clearFocus(): void {
    this.focus.set(null);
    this.load();
  }

  protected backToChart(): void {
    this.clearSearch();
    if (this.focus()) this.clearFocus();
  }

  // ── what the row shows ────────────────────────────────────────

  /**
   * The debit column, or `null` for a dash.
   *
   * A zero belongs in the account's **own** nature column: an untouched asset
   * reading `0.00` under مدين says "nothing has moved here", while a dash in
   * both columns says nothing at all.
   */
  protected debit(node: { balance: number; normalBalance: string }): number | null {
    if (node.balance > 0) return node.balance;
    if (node.balance === 0 && node.normalBalance === 'debit') return 0;
    return null;
  }

  protected credit(node: { balance: number; normalBalance: string }): number | null {
    if (node.balance < 0) return -node.balance;
    if (node.balance === 0 && node.normalBalance === 'credit') return 0;
    return null;
  }

  /**
   * What a root tile prints: the size of the balance, with the side it sits on
   * carried by the nature line under it rather than by a minus sign.
   */
  protected magnitude(node: { balance: number }): number {
    return node.balance < 0 ? -node.balance : node.balance;
  }

  /** A debit sitting on a credit account, or the reverse. Usually a mistake. */
  protected isOffNature(node: {
    balance: number;
    normalBalance: string;
  }): boolean {
    return (
      (node.normalBalance === 'debit' && node.balance < 0) ||
      (node.normalBalance === 'credit' && node.balance > 0)
    );
  }

  protected isRevealed(id: ObjectId): boolean {
    return !this.hideBalance() || this.revealedRows().has(id);
  }

  protected revealRow(id: ObjectId, event?: Event): void {
    event?.stopPropagation();
    const next = new Set(this.revealedRows());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.revealedRows.set(next);
  }

  private toggleHideBalance(value: boolean): void {
    if (this.hideBalance() === value) return;
    this.hideBalance.set(value);
    this.storage.set(HIDE_BALANCE_KEY, value);
    // Revealing everything then re-masking should not leave rows exposed.
    if (value) this.revealedRows.set(new Set());
  }

  private toggleShowDescription(value: boolean): void {
    if (this.showDescription() === value) return;
    this.showDescription.set(value);
    this.storage.set(SHOW_DESCRIPTION_KEY, value);
  }

  /**
   * One guide line per level above this row.
   *
   * The indent IS the hierarchy on this screen — there is no depth field in the
   * response and none is needed, because nesting carries it.
   */
  protected guides(level: number): readonly number[] {
    return Array.from({ length: level }, (_, index) => index);
  }

  // ── row actions ───────────────────────────────────────────────

  /** Deep-linkable create/edit modal: `?account=new` or `?account=<id>`. */
  protected readonly accountRoute = injectModalHost().bind({
    param: 'account',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        AccountFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.applySaved(saved as AccountRow);
      });
      return ref;
    },
  });

  /** A heading holds no lines, so it has no statement to open. */
  protected openLedger(node: ChartNode, event?: Event): void {
    event?.stopPropagation();
    if (!node.isPostable) return;
    void this.router.navigate(['/accounting/reports/ledger', node._id], {
      queryParams: { to: this.filters.getRawValue().asOfDate || undefined },
    });
  }

  /**
   * Add a sub-account under this node.
   *
   * When the node carries a `hint`, its children come from another module — so
   * the action goes THERE instead of opening the create form. That is the whole
   * point of the notice: nothing stops the user server-side, so the screen is
   * what steers.
   */
  protected addChild(node: ChartNode, event?: Event): void {
    event?.stopPropagation();

    if (node.hint) {
      void this.router.navigateByUrl(node.hint.url);
      return;
    }

    const ref = this.modalService.open(
      AccountFormModal,
      // The type travels WITH the parent: a child inherits it, so the form
      // must not open on `asset` under an expense heading and be refused on
      // save. `accountType` is the node's own — the chart carries it per row.
      { data: { value: 'new', parentId: node._id, parentType: node.accountType } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      if (saved) this.applySaved(saved as AccountRow);
    });
  }

  protected edit(node: ChartNode, event?: Event): void {
    event?.stopPropagation();
    this.accountRoute.open(node._id);
  }

  protected hintMessage(node: ChartNode): string {
    if (!node.hint) return '';
    return this.lang.lang() === 'ar' ? node.hint.message.ar : node.hint.message.en;
  }

  /** Retire or re-enable — the softer half of the delete decision. */
  protected toggleActive(node: ChartNode, event?: Event): void {
    event?.stopPropagation();
    const activating = !node.isActive;

    void this.confirm
      .ask({
        titleKey: activating
          ? 'factory.accounts.activateTitle'
          : 'factory.accounts.deactivateTitle',
        messageKey: activating
          ? 'factory.accounts.activateMessage'
          : 'factory.accounts.deactivateMessage',
        color: activating ? 'success' : 'warning',
        action: () =>
          this.api
            .update(node._id, { isActive: activating })
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.accounts.saved'),
          type: 'success',
        });
        this.nodes.update((nodes) =>
          this.patchNode(nodes, node._id, { isActive: activating }),
        );
      });
  }

  protected remove(node: ChartNode, event?: Event): void {
    event?.stopPropagation();

    void this.confirm
      .ask({
        titleKey: 'factory.accounts.deleteTitle',
        messageKey: node.childrenCount
          ? 'factory.accounts.deleteHasChildren'
          : 'factory.accounts.deleteMessage',
        color: 'error',
        action: () =>
          this.api
            .remove(node._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.accounts.deleted'),
          type: 'error',
        });
        this.nodes.update((nodes) => this.dropNode(nodes, node._id));
      });
  }

  // ── tree plumbing ─────────────────────────────────────────────

  private flatten(nodes: ChartNode[], level: number): ChartRow[] {
    const rows: ChartRow[] = [];

    for (const node of nodes) {
      // Anything that arrived nested is loaded and open — the levels the user
      // asked for are on screen — unless they closed it since.
      const expanded =
        node.children.length > 0 && !this.collapsed().has(node._id);

      rows.push({
        node,
        level,
        expanded,
        loading: this.fetching().has(node._id),
      });

      if (expanded) rows.push(...this.flatten(node.children, level + 1));
    }
    return rows;
  }

  // ── folding a save into the tree already on screen ────────────

  /*
   * Why these exist instead of `load()`.
   *
   * `load()` replaces `nodes` with a fresh `depth`-level fetch, and every
   * branch the user opened past that depth was its own request — so a reload
   * COLLAPSES the chart. Adding three sub-accounts to one heading meant
   * re-opening the same path three times, and the deeper the account the worse
   * it got.
   *
   * Nothing below recomputes a balance, and nothing needs to: the server
   * refuses to delete an account that carries entries (`accountInUse`) or
   * children (`accountHasChildren`), and one just created has neither. Every
   * node these touch therefore has a zero balance, so no ancestor total and no
   * figure in the summary strip can move.
   */

  /** The saved record, folded in: inserted, patched, or moved. */
  private applySaved(row: AccountRow): void {
    const existing = this.findNode(this.nodes(), row._id);

    if (!existing) {
      this.nodes.update((nodes) => this.addNode(nodes, this.toChartNode(row)));
      // A branch somebody just added to should not stay shut on them.
      if (row.parentId) this.uncollapse(String(row.parentId));
      return;
    }

    const parentId = row.parentId ? String(row.parentId) : null;

    // Re-parented: out of where it was, in where it now belongs — carrying its
    // own subtree and balance, which the move does not change.
    if (parentId !== existing.parentId) {
      this.nodes.update((nodes) =>
        this.addNode(this.dropNode(nodes, row._id), {
          ...existing,
          ...this.editableFields(row),
        }),
      );
      if (parentId) this.uncollapse(parentId);
      return;
    }

    this.nodes.update((nodes) =>
      this.patchNode(nodes, row._id, this.editableFields(row)),
    );
  }

  /** Only what a save can change — never `balance`, `children` or the counts. */
  private editableFields(row: AccountRow): Partial<ChartNode> {
    return {
      code: row.code,
      name: row.name,
      description: row.description,
      accountType: row.type,
      normalBalance: normalBalanceOf(row.type),
      isActive: row.isActive,
      parentId: row.parentId ? String(row.parentId) : null,
    };
  }

  private toChartNode(row: AccountRow): ChartNode {
    return {
      _id: row._id,
      hint: null,
      isSystem: false,
      childrenCount: 0,
      // The server's own rule: a heading takes no entries, and neither does an
      // account with children — a new one has none yet.
      isPostable: !row.isGroup,
      balance: 0,
      children: [],
      ...this.editableFields(row),
    } as ChartNode;
  }

  private findNode(nodes: ChartNode[], id: ObjectId): ChartNode | null {
    for (const node of nodes) {
      if (node._id === id) return node;
      const hit = this.findNode(node.children, id);
      if (hit) return hit;
    }
    return null;
  }

  private patchNode(
    nodes: ChartNode[],
    id: ObjectId,
    patch: Partial<ChartNode>,
  ): ChartNode[] {
    return nodes.map((node) =>
      node._id === id
        ? { ...node, ...patch }
        : node.children.length
          ? { ...node, children: this.patchNode(node.children, id, patch) }
          : node,
    );
  }

  /**
   * Removes one node and corrects the count on whatever held it.
   *
   * `isPostable` on an emptied parent is deliberately left alone. Whether it
   * may take entries again depends on its `isGroup`, which the chart response
   * does not carry — and hiding a ledger link on an account that could take one
   * is recoverable, while offering one that answers 422 is not.
   */
  private dropNode(nodes: ChartNode[], id: ObjectId): ChartNode[] {
    const index = nodes.findIndex((node) => node._id === id);
    if (index >= 0) return [...nodes.slice(0, index), ...nodes.slice(index + 1)];

    let changed = false;
    const next = nodes.map((node) => {
      if (!node.children.length) return node;
      const children = this.dropNode(node.children, id);
      if (children === node.children) return node;
      changed = true;
      return {
        ...node,
        children,
        childrenCount: Math.max(0, node.childrenCount - 1),
      };
    });

    return changed ? next : nodes;
  }

  /**
   * Puts a new account where it belongs — or, under a closed branch, only
   * counts it.
   *
   * A branch is fully loaded only when `children.length === childrenCount`.
   * Pushing into one that is not would render a parent holding exactly one
   * account and claim that was all of them; `flatten` reads a non-empty
   * `children` as "loaded and open". So an unloaded parent gets its count
   * bumped and nothing else: the chevron updates, and the real list arrives
   * when somebody opens it.
   */
  private addNode(nodes: ChartNode[], node: ChartNode): ChartNode[] {
    if (!node.parentId) return this.inCodeOrder([...nodes, node]);

    return nodes.map((candidate) => {
      if (candidate._id !== node.parentId) {
        return candidate.children.length
          ? { ...candidate, children: this.addNode(candidate.children, node) }
          : candidate;
      }

      const loaded = candidate.children.length === candidate.childrenCount;
      return {
        ...candidate,
        childrenCount: candidate.childrenCount + 1,
        // It has a child now, so nothing may be posted to it whatever it is.
        isPostable: false,
        children: loaded
          ? this.inCodeOrder([...candidate.children, node])
          : candidate.children,
      };
    });
  }

  /** The chart's own order — the server sorts by `code`, and so does this. */
  private inCodeOrder(nodes: ChartNode[]): ChartNode[] {
    return [...nodes].sort((a, b) =>
      a.code.localeCompare(b.code, undefined, { numeric: true }),
    );
  }

  /** Puts a fetched level under its parent, without mutating what is rendered. */
  private splice(
    nodes: ChartNode[],
    parentId: ObjectId,
    children: ChartNode[],
  ): ChartNode[] {
    return nodes.map((node) =>
      node._id === parentId
        ? { ...node, children }
        : node.children.length
          ? { ...node, children: this.splice(node.children, parentId, children) }
          : node,
    );
  }

  private uncollapse(id: ObjectId): void {
    const next = new Set(this.collapsed());
    next.delete(id);
    this.collapsed.set(next);
  }

  private stopFetching(id: ObjectId): void {
    const next = new Set(this.fetching());
    next.delete(id);
    this.fetching.set(next);
  }
}
