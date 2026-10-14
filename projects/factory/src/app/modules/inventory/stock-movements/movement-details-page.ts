import { DatePipe } from '@angular/common';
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
import { LocalizedPipe } from '@space/core-translate';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  FormArray,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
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
  Column,
  Datepicker,
  Kpi,
  Loading,
  Option,
  SaControl,
  Select,
  Table,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import { forkJoin, of, switchMap, tap } from 'rxjs';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { ViewField } from '../../../shared/view-field/view-field';
import { ItemsApi, WarehousesApi } from '../data-access/inventory.api';
import { StockLotsApi, StockMovementsApi } from '../data-access/stock.api';
import { MoneyPipe } from '../../../shared/money.pipe';
import {
  canReverse,
  formatQuantity,
  isDraft,
  movementTone,
  MOVEMENT_DIRECTIONS,
  StockDirection,
  StockLotRow,
  StockMovementEnums,
  StockMovementLine,
  StockMovementPayload,
  StockMovementRow,
  StockMovementType,
} from '../data-access/stock.models';
import { LiveDocumentBanner, liveDocument } from '../../../shared/live-document/live-document';

/**
 * A handle on the lines `FormArray`, set inside the `form` factory and read
 * inside `load`.
 *
 * `FormArray.patchValue` **silently drops values past the array's current
 * length**, so a movement with four lines patched into an array of one keeps
 * only the first. The array has to be GROWN before the patch, and `load` has no
 * other way to reach it: the two factories run in separate injection contexts.
 *
 * The row rides along for the same reason `FormStore` needs a holder at all —
 * it exposes the form, not the record.
 */
interface MovementHolder {
  array: FormArray<FormGroup> | null;
  row: StockMovementRow | null;
}

const MOVEMENT_HOLDER = new InjectionToken<MovementHolder>('stock-movement-details-holder');

/** One blank line. `direction` is filled from the movement type, not by the user. */
function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    itemId: fb.control<ObjectId | null>(null, Validators.required),
    lotId: fb.control<ObjectId | null>(null),
    warehouseId: fb.control<ObjectId | null>(null, Validators.required),
    direction: fb.control<StockDirection>('in'),
    quantity: fb.control<number | null>(null, [
      Validators.required,
      Validators.min(0.001),
    ]),
    unitCost: fb.control<number | null>(null),
    notes: fb.control(''),
  });
}

function num(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** What a line needs to know about the item it names. */
interface ItemHint {
  tracking: string;
  baseUomCode: string;
}

/**
 * One stock movement, whole (`/inventory/stock-movements/:id`).
 *
 * ## Why this is a page and not the modal it replaced
 *
 * The old dialog did three jobs at once: keying a new movement, editing a draft,
 * and rendering a posted one read-only. Its line grid carried a 1,024-pixel
 * minimum width inside a dialog with nowhere to scroll, and the read-only branch
 * meant every control had a `[readonly]` binding that had to be remembered.
 *
 * Creating is now one line in a dialog ({@link StockMovementFormModal}); the rest
 * is here, where a grid has the width it needs and the posting actions sit above
 * it.
 *
 * ## A posted movement is a RECORD, not a disabled form
 *
 * The server refuses `PATCH` on anything past draft, so every control would be
 * an invitation that cannot be accepted. A definition list and a plain table say
 * "this is what happened" instead of "this is a field you may not touch", and
 * nobody has to click to find out which.
 *
 * ## Reversal is not deletion, and both rows count
 *
 * A reversed movement keeps its row and **still counts** — it and its reversal
 * net to zero only if both are counted. So `reversed` is a visible state with a
 * badge of its own, and the page links the two documents in both directions
 * rather than hiding either.
 *
 * ## Post is a separate grant from create
 *
 * `stockMovementsPost` is not implied by `stockMovementsCreate`: keying a truck
 * ticket at the weighbridge and committing it to the ledger are routinely two
 * people. A storekeeper who can create must not see a primary action that 403s.
 */
@Component({
  selector: 'app-movement-details-page',
  templateUrl: './movement-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LiveDocumentBanner,
    LocalizedPipe,
    DatePipe,
    ReactiveFormsModule,
    TranslocoDirective,
    HasPermDirective,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Datepicker,
    Card,
    Kpi,
    Table,
    Column,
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
      provide: MOVEMENT_HOLDER,
      useFactory: (): MovementHolder => ({ array: null, row: null }),
    },
    provideFormStore<StockMovementRow, StockMovementRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          date: fb.control('', Validators.required),
          movementType: fb.control<StockMovementType | null>(null, Validators.required),
          description: fb.control('', Validators.required),
          reference: fb.control(''),
          notes: fb.control(''),
          lines: fb.array([lineGroup(fb)]),
        });

        inject(MOVEMENT_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      /*
       * `paramMap`, not `snapshot`: the page navigates to itself — a reversal
       * links to its original and back — and the router reuses the component, so
       * a snapshot goes on showing the first id while the URL says another.
       */
      load: () => {
        const fb = inject(NonNullableFormBuilder);
        const holder = inject(MOVEMENT_HOLDER);
        const api = inject(StockMovementsApi);

        return inject(ActivatedRoute).paramMap.pipe(
          switchMap((params) => api.get(params.get('id') as ObjectId)),
          tap((row) => {
            holder.row = row;
            // Grown before the patch — see the note on `MovementHolder`.
            const array = holder.array;
            if (!array) return;
            const wanted = row.lines?.length ?? 0;
            while (array.length < wanted) array.push(lineGroup(fb));
            while (array.length > wanted && array.length > 1) {
              array.removeAt(array.length - 1);
            }
          }),
        );
      },
      toForm: (row) => ({
        date: String(row.date).slice(0, 10),
        movementType: row.movementType,
        description: row.description,
        reference: row.reference ?? '',
        notes: row.notes ?? '',
        lines: (row.lines ?? []).map((line) => ({
          itemId: line.itemId,
          lotId: line.lotId ?? null,
          warehouseId: line.warehouseId,
          direction: line.direction,
          quantity: line.quantity,
          unitCost: line.unitCost ?? null,
          notes: line.notes ?? '',
        })),
      }),
      submit: (value) => {
        const v = value as Record<string, any>;
        const holder = inject(MOVEMENT_HOLDER);

        const body: StockMovementPayload = {
          date: v['date'],
          movementType: v['movementType'],
          description: String(v['description'] ?? '').trim(),
          reference: String(v['reference'] ?? '').trim() || undefined,
          notes: String(v['notes'] ?? '').trim() || undefined,
          lines: (v['lines'] ?? [])
            // A row somebody added and left blank is dropped rather than sent as
            // a validation error they did not ask for.
            .filter((line: any) => line.itemId && line.warehouseId)
            .map((line: any) => ({
              itemId: line.itemId,
              ...(line.lotId ? { lotId: line.lotId } : {}),
              warehouseId: line.warehouseId,
              direction: line.direction,
              quantity: num(line.quantity) ?? 0,
              ...(num(line.unitCost) !== undefined && line.direction === 'in'
                ? { unitCost: num(line.unitCost) }
                : {}),
              ...(String(line.notes ?? '').trim()
                ? { notes: String(line.notes).trim() }
                : {}),
            })),
        };

        return inject(StockMovementsApi).update(holder.row!._id, body);
      },
      successToastKey: 'factory.stockMovements.saved',
      embedded: true,
    }),
  ],
})
export class MovementDetailsPage {
  protected readonly PERM = PERM;
  protected readonly quantity = formatQuantity;
  protected readonly tone = movementTone;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    StockMovementRow,
    StockMovementRow
  >;
  protected readonly form = this.store.form as FormGroup;

  private readonly holder = inject(MOVEMENT_HOLDER);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(StockMovementsApi);
  private readonly lots = inject(StockLotsApi);
  private readonly items = inject(ItemsApi);
  private readonly warehouses = inject(WarehousesApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly row = signal<StockMovementRow | null>(null);
  protected readonly busy = signal(false);

  protected readonly enums = signal<StockMovementEnums>({
    types: [],
    statuses: [],
    directions: [],
    sources: [],
  });

  /**
   * Names for the ids a line carries.
   *
   * A movement line stores `itemId`, `warehouseId` and `lotId` and nothing else —
   * the server populates neither on read. The editable view gets its names from
   * the pickers; the READ-ONLY view has no pickers, so a posted movement would
   * otherwise render three columns of ObjectIds, which is a table nobody can use.
   *
   * Resolved per distinct id rather than through the lookup cache: a `/lookup`
   * is capped at 50 rows, and the one item a six-month-old movement names is
   * exactly the one outside that window.
   */
  protected readonly labels = signal<Record<string, string>>({});

  /** Which item each line names, so the lot picker and unit hint can react. */
  private readonly lineItems = signal<Record<number, ItemHint | null>>({});

  /** Candidate lots per line, from `/stock-lots/available`. */
  protected readonly lineLots = signal<Record<number, StockLotRow[]>>({});

  protected readonly loading = computed(() => this.store.status() === 'loading');

  /**
   * The lines as the server sent them — the read-only table's rows.
   *
   * Resolved here rather than with a `?? []` in the template: the row type says
   * `lines` is always present, so the fallback the runtime genuinely needs reads
   * to the template compiler as dead code.
   */
  protected readonly documentLines = computed(() => this.row()?.lines ?? []);
  protected readonly lineCount = computed(() => this.documentLines().length);

  /** A posted or reversed movement is a record. */
  protected readonly readOnly = computed(() => {
    const row = this.row();
    return !row || !isDraft(row);
  });

  protected readonly canPost = computed(() => {
    const row = this.row();
    return !!row && isDraft(row);
  });

  /**
   * Was this movement created by a document rather than typed?
   *
   * Drives the notice explaining where the correction belongs. `reversal` is
   * NOT one of these: a reversal is undoable here, which is what makes a wrong
   * correction correctable.
   */
  protected readonly belongsToDocument = computed(() => {
    const source = this.row()?.source;
    return !!source && source !== 'manual' && source !== 'reversal';
  });

  protected readonly canReverse = computed(() => {
    const row = this.row();
    return !!row && canReverse(row);
  });

  /**
   * The form's value, as a signal.
   *
   * `allowed` and `transferGaps` used to read `form.get(...).value` inside a
   * `computed`. That is not a signal read, so both memoised on their first
   * evaluation and never ran again: the "live" transfer imbalance was worked
   * out once, on an empty form, and showed nothing however unbalanced the lines
   * became — the warning only arrived at Post, as `transferNotBalanced`. The
   * direction choice likewise followed the loaded row and ignored a changed type.
   */
  private readonly snapshot = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });

  /** The directions this type allows. One entry means it is not a choice. */
  private readonly allowed = computed<StockDirection[]>(() => {
    const type = this.row()?.movementType ?? null;
    const chosen = (this.snapshot()?.movementType as StockMovementType | null) ?? type;
    return chosen ? (MOVEMENT_DIRECTIONS[chosen] ?? []) : [];
  });

  protected readonly directionIsChoice = computed(() => this.allowed().length > 1);
  protected readonly directions = computed(() => this.allowed());

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }

  /**
   * A transfer's imbalance, per item and lot, shown live.
   *
   * Informational rather than blocking: a draft MAY be unbalanced — refusing to
   * save half-keyed work pushes people back onto paper — and it is *Post* that
   * the rule bites on, which is exactly the server's own behaviour.
   */
  protected readonly transferGaps = computed(() => {
    const value = this.snapshot() as {
      movementType?: StockMovementType | null;
      lines?: {
        itemId?: ObjectId | null;
        lotId?: ObjectId | null;
        quantity?: unknown;
        direction?: StockDirection;
      }[];
    };
    if (value?.movementType !== 'transfer') {
      return [] as { key: string; gap: number }[];
    }

    const net = new Map<string, number>();
    for (const line of value.lines ?? []) {
      if (!line.itemId) continue;
      const key = `${line.itemId}|${line.lotId ?? ''}`;
      const quantity = num(line.quantity) ?? 0;
      const signed = line.direction === 'in' ? quantity : -quantity;
      net.set(key, (net.get(key) ?? 0) + signed);
    }

    return [...net.entries()]
      .filter(([, gap]) => Math.abs(gap) > 0.001)
      .map(([key, gap]) => ({ key, gap: Math.round(gap * 1000) / 1000 }));
  });

  /**
   * Keeps this page current while somebody else works on the same document —
   * see `liveDocument`. Unsaved edits are never overwritten; the banner asks.
   */
  protected readonly live = liveDocument({
    type: 'erp_stock_movements',
    reload: () => this.store.reload(),
    dirty: () => this.form.dirty,
  });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    this.form
      .get('movementType')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.applyDirection());

    effect(() => {
      if (this.store.status() !== 'loaded') return;

      const row = this.holder.row;
      if (!row || row === this.row()) return;

      this.row.set(row);
      this.resolveLabels(row);
      if (isDraft(row)) this.primeLines(row);
    });
  }

  // ── label resolution ──────────────────────────────────────────────────────

  /**
   * One request per DISTINCT id, not per line: a twelve-line transfer of one
   * item between two halls is three requests, not twenty-four.
   */
  private resolveLabels(row: StockMovementRow): void {
    const lines = row.lines ?? [];
    const itemIds = [...new Set(lines.map((line) => String(line.itemId)))];
    const warehouseIds = [...new Set(lines.map((line) => String(line.warehouseId)))];
    const lotIds = [
      ...new Set(lines.map((line) => line.lotId).filter(Boolean).map(String)),
    ];

    forkJoin({
      items: itemIds.length
        ? forkJoin(itemIds.map((id) => this.items.get(id)))
        : of([] as any[]),
      warehouses: warehouseIds.length
        ? forkJoin(warehouseIds.map((id) => this.warehouses.get(id)))
        : of([] as any[]),
      lots: lotIds.length
        ? forkJoin(lotIds.map((id) => this.lots.get(id)))
        : of([] as StockLotRow[]),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ items, warehouses, lots }) => {
          const map: Record<string, string> = {};
          for (const item of items) map[String(item._id)] = item.code ?? '';
          for (const warehouse of warehouses) {
            map[String(warehouse._id)] = warehouse.code ?? '';
          }
          for (const lot of lots) map[String(lot._id)] = lot.code ?? '';
          this.labels.set(map);
        },
        // A name that will not resolve is a dash, not a broken page: the
        // quantities and costs are the point of the table and they are here.
        error: () => this.labels.set({}),
      });
  }

  /** The resolved name for one id, or a dash. */
  protected label(id: ObjectId | null | undefined): string {
    if (!id) return '—';
    return this.labels()[String(id)] || '—';
  }

  // ── the line editor (drafts only) ─────────────────────────────────────────

  /**
   * Fills the per-line item hints for a record that was LOADED rather than keyed.
   *
   * `sa-select` emits `chosed` on a user pick and **not** on a programmatic
   * patch, so nothing calls `onItemChange` when an existing draft opens — which
   * left `isTracked()` false for every line and rendered a reel's lot column as
   * a dash. Priming from the loaded row is what makes an edit show what a create
   * shows.
   */
  private primeLines(row: StockMovementRow): void {
    (row.lines ?? []).forEach((line: StockMovementLine, index: number) => {
      this.items
        .get(line.itemId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((item) => {
          this.setItemHint(index, {
            tracking: item?.tracking ?? 'none',
            baseUomCode: item?.baseUom?.symbol ?? item?.baseUom?.code ?? '',
          });
          this.loadLots(index);
        });
    });
  }

  /**
   * Fills every line's direction from the type, unless the type offers a choice.
   *
   * Without this a draft that opened on `receipt`, had its lines keyed and was
   * then switched to `issue` would post `in` lines on an issue — which the
   * server refuses with a message about a direction the user never saw.
   */
  private applyDirection(): void {
    // Read from the CONTROL, not from `allowed()`. This runs inside the type
    // control's own valueChanges, which fires before the form-level
    // valueChanges that `snapshot` listens to — so at this instant `allowed()`
    // still describes the PREVIOUS type and would stamp its direction instead.
    const type = this.form.get('movementType')!.value as StockMovementType | null;
    const allowed = type ? (MOVEMENT_DIRECTIONS[type] ?? []) : [];
    if (allowed.length !== 1) return;
    for (const line of this.lines.controls) {
      // Emitted, so `snapshot` — and the transfer gaps read from it — see it.
      line.get('direction')!.setValue(allowed[0]);
    }
  }

  protected addLine(): void {
    const group = lineGroup(this.fb);
    group.get('direction')!.setValue(this.allowed()[0] ?? 'in');
    this.lines.push(group);
  }

  /** One line must always remain, or the form has nothing to submit. */
  protected removeLine(index: number): void {
    if (this.lines.length <= 1) return;
    this.lines.removeAt(index);
    const lots = { ...this.lineLots() };
    delete lots[index];
    this.lineLots.set(lots);
  }

  protected onItemChange(index: number): void {
    const line = this.lines.at(index);
    const itemId = line.get('itemId')!.value as ObjectId | null;

    line.get('lotId')!.setValue(null);

    if (!itemId) {
      this.setItemHint(index, null);
      return;
    }

    this.items
      .get(itemId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((item) => {
        this.setItemHint(index, {
          tracking: item?.tracking ?? 'none',
          baseUomCode: item?.baseUom?.symbol ?? item?.baseUom?.code ?? '',
        });
        this.loadLots(index);
      });
  }

  /** A changed warehouse changes which lots are in it. */
  protected onWarehouseChange(index: number): void {
    this.lines.at(index).get('lotId')!.setValue(null);
    this.loadLots(index);
  }

  private loadLots(index: number): void {
    const line = this.lines.at(index);
    const itemId = line.get('itemId')!.value as ObjectId | null;
    const warehouseId = line.get('warehouseId')!.value as ObjectId | null;
    if (!itemId || !this.isTracked(index)) return;

    const chosen = line.get('lotId')!.value as ObjectId | null;

    this.lots
      .available({ itemId, warehouseId: warehouseId ?? undefined })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => {
        /*
         * A draft can name a lot that something else has since consumed, and
         * `/available` correctly omits it. Dropping it from the options would
         * blank the picker and read as "no lot chosen", which is a different and
         * wrong statement — so the named lot is kept and the post fails honestly
         * with `insufficientStock` if it really is gone.
         */
        const needsChosen = chosen && !rows.some((lot) => lot._id === chosen);
        if (!needsChosen) {
          this.lineLots.set({ ...this.lineLots(), [index]: rows });
          return;
        }

        this.lots
          .get(chosen!)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe((lot) =>
            this.lineLots.set({ ...this.lineLots(), [index]: [lot, ...rows] }),
          );
      });
  }

  private setItemHint(index: number, hint: ItemHint | null): void {
    this.lineItems.set({ ...this.lineItems(), [index]: hint });
  }

  /**
   * The lots offered on one line.
   *
   * A method rather than `lineLots()[i] ?? []` in the template: the record is
   * typed `Record<number, StockLotRow[]>`, so the compiler believes every index
   * is populated and flags the fallback as dead — while at runtime a line whose
   * lots have not been fetched yet indexes to `undefined`, and `@for` over that
   * throws. The fallback is real; only its type is not.
   */
  protected lotsFor(index: number): StockLotRow[] {
    return this.lineLots()[index] ?? [];
  }

  protected isTracked(index: number): boolean {
    const tracking = this.lineItems()[index]?.tracking;
    return tracking === 'batch' || tracking === 'reel';
  }

  protected baseUnit(index: number): string {
    return this.lineItems()[index]?.baseUomCode ?? '';
  }

  /** `in` states its price; `out` is stamped by the server at the moving average. */
  protected costIsEditable(index: number): boolean {
    return this.lines.at(index).get('direction')!.value === 'in';
  }

  /** The value of one line, for the row footer — the same arithmetic the server does. */
  protected lineValue(index: number): number {
    const line = this.lines.at(index);
    const quantity = num(line.get('quantity')!.value) ?? 0;
    const cost = num(line.get('unitCost')!.value) ?? 0;
    return Math.round(quantity * cost * 100) / 100;
  }

  // ── lifecycle actions ─────────────────────────────────────────────────────

  /**
   * Commits the movement to the ledger.
   *
   * Everything is re-validated server-side here, not trusted from the draft, so
   * this is the call that produces the interesting errors — a reel consumed
   * since it was keyed fails now. Handing the request to the confirm dialog is
   * what puts the spinner on its button and keeps the refusal on screen.
   */
  protected post(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    let posted: StockMovementRow | null = null;

    void this.confirm
      .ask({
        titleKey: 'factory.stockMovements.postTitle',
        messageKey: 'factory.stockMovements.postMessage',
        color: 'success',
        action: () =>
          this.api.post(row._id).pipe(
            tap((updated) => (posted = updated)),
            takeUntilDestroyed(this.destroyRef),
          ),
      })
      .then((done) => {
        if (!done || !posted) return;
        this.toaster.show({
          icon: 'check-mark',
          type: 'success',
          message: this.transloco.translate('factory.stockMovements.posted'),
        });
        // Reload rather than patch: posting stamps every line's cost, the total
        // and the journal entry, and the read-only view renders all three.
        this.store.reload();
      });
  }

  /**
   * Undoes a posted movement with an equal and opposite one, and goes there.
   *
   * Both rows stay in the register — the confirmation says so, because somebody
   * expecting a delete will otherwise report the original as a bug.
   */
  protected reverse(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    let reversal: StockMovementRow | null = null;

    void this.confirm
      .ask({
        titleKey: 'factory.stockMovements.reverseTitle',
        messageKey: 'factory.stockMovements.reverseMessage',
        color: 'warning',
        action: () =>
          this.api.reverse(row._id).pipe(
            tap((created) => (reversal = created)),
            takeUntilDestroyed(this.destroyRef),
          ),
      })
      .then((done) => {
        if (!done || !reversal) return;
        this.toaster.show({
          icon: 'undo',
          type: 'warning',
          message: this.transloco.translate('factory.stockMovements.reversed', {
            code: reversal!.code,
          }),
        });
        // To the reversal, which is the document that now needs reading.
        this.open(reversal!._id);
      });
  }

  /** Drafts only. A posted movement refuses DELETE server-side as well. */
  protected remove(): void {
    const row = this.row();
    if (!row) return;

    void this.confirm
      .ask({
        titleKey: 'factory.stockMovements.deleteTitle',
        messageKey: 'factory.stockMovements.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          type: 'error',
          message: this.transloco.translate('factory.stockMovements.deleted'),
        });
        void this.router.navigate(['/inventory/stock-movements']);
      });
  }

  /** Follow a reversal link. The page reloads itself off `paramMap`. */
  protected open(id: ObjectId): void {
    void this.router.navigate(['/inventory/stock-movements', id]);
  }
}
