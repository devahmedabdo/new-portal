import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { ItemsApi } from '../data-access/inventory.api';
import { StockLotsApi, StockMovementsApi } from '../data-access/stock.api';
import {
  formatQuantity,
  MOVEMENT_DIRECTIONS,
  StockDirection,
  StockLotRow,
  StockMovementEnums,
  StockMovementLinePayload,
  StockMovementPayload,
  StockMovementRow,
  StockMovementType,
} from '../data-access/stock.models';

/** Blank numeric input yields `''` or `null`; neither should reach the API. */
function num(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * The line — or the two lines — one screenful of fields describes.
 *
 * Exported and pure so the transfer rule can be pinned by a spec: a transfer
 * keyed here MUST come out as a matching `out` and `in` of the same item, lot
 * and quantity, because that is what makes it balance by construction. Get it
 * wrong and the save still succeeds — a draft is allowed to be unbalanced — and
 * the failure only appears later, at Post, as `transferNotBalanced` against a
 * form that never showed a second line.
 */
export function buildMovementLines(
  v: Record<string, unknown>,
): StockMovementLinePayload[] {
  const type = v['movementType'] as StockMovementType;
  const lotId = v['lotId'] as ObjectId | null;
  const direction = v['direction'] as StockDirection;
  const unitCost = num(v['unitCost']);

  /** The half of a line that is the same on both sides of a transfer. */
  const base = {
    itemId: v['itemId'] as ObjectId,
    // Omitted, not null: the server refuses a lot on an untracked item, and
    // `null` would still be a key it has to reject.
    ...(lotId ? { lotId } : {}),
    quantity: num(v['quantity']) ?? 0,
  };

  if (type === 'transfer') {
    return [
      { ...base, warehouseId: v['warehouseId'] as ObjectId, direction: 'out' },
      { ...base, warehouseId: v['toWarehouseId'] as ObjectId, direction: 'in' },
    ];
  }

  return [
    {
      ...base,
      warehouseId: v['warehouseId'] as ObjectId,
      direction,
      // Omitted on an `out` line so the server stamps the moving average.
      // Sending 0 would claim the issue was free.
      ...(unitCost !== undefined && direction === 'in' ? { unitCost } : {}),
    },
  ];
}

/** What a line needs to know about the item it names. */
interface ItemHint {
  tracking: string;
  baseUomCode: string;
}

/**
 * Key one stock movement — **one line of it**.
 *
 * ## Why this is a single line when a movement may have twenty
 *
 * The old modal was a horizontally-scrolling grid, 1,024 pixels of minimum
 * width inside a dialog, that also carried the read-only rendering of a posted
 * movement. It was one dialog doing three jobs, and the commonest movement in a
 * paper mill — *this reel went into that hall* — needed exactly one of its rows.
 *
 * So this collects one line as a plain column of fields, and adding the second,
 * third and twentieth belongs to the movement's own page, which has the width
 * for a grid and the posting actions beside it. See {@link MovementDetailsPage}.
 *
 * ## A transfer is asked for as ONE movement, not two lines
 *
 * `transfer` is the only type the server balances, and a user thinks of it as
 * *move 3 tons of pulp from the yard to the mill* — one act with two warehouses,
 * not two rows that happen to cancel. So the form asks for a **from** and a
 * **to**, and `submit` writes the matching `out` and `in`. A transfer keyed here
 * therefore balances by construction, which is the failure (`transferNotBalanced`)
 * that a line grid produced most often.
 *
 * ## The direction comes from the type, and is only asked for when it is a choice
 *
 * A receipt books stock in; an issue books it out. Asking twice is how a form
 * produces `movementDirectionInvalid`, so the direction is taken from
 * {@link MOVEMENT_DIRECTIONS} — the mirror of the server's own table — and a
 * picker appears only for `adjustment`, where a stock count genuinely corrects
 * either way. (`transfer` also allows both, and is handled by the two-warehouse
 * shape above rather than by a direction control.)
 *
 * ## `unitCost` is asked for on the way in and never on the way out
 *
 * A receipt states its price. An issue does not: the server prices it at the
 * moving average at the moment of posting and stamps the figure onto the line.
 * A number typed here for an `out` line would override the factory's own
 * valuation with a guess.
 *
 * ## Create only
 *
 * There is no `load`. A draft is edited, and a posted movement read, on
 * `/inventory/stock-movements/:id`.
 */
@Component({
  selector: 'app-stock-movement-form-modal',
  templateUrl: './stock-movement-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Datepicker,
    Alert,
  ],
  providers: [
    provideFormStore<null, StockMovementRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          movementType: fb.control<StockMovementType | null>(null, Validators.required),
          date: fb.control(today(), Validators.required),
          description: fb.control('', Validators.required),
          reference: fb.control(''),

          itemId: fb.control<ObjectId | null>(null, Validators.required),
          lotId: fb.control<ObjectId | null>(null),
          warehouseId: fb.control<ObjectId | null>(null, Validators.required),
          /** The receiving hall. Required for a `transfer` and unused otherwise. */
          toWarehouseId: fb.control<ObjectId | null>(null),
          direction: fb.control<StockDirection>('in'),
          quantity: fb.control<number | null>(null, [
            Validators.required,
            Validators.min(0.001),
          ]),
          unitCost: fb.control<number | null>(null),
        });
      },
      submit: (value) => {
        const v = value as Record<string, unknown>;

        const body: StockMovementPayload = {
          date: String(v['date'] ?? '') || undefined,
          movementType: v['movementType'] as StockMovementType,
          description: String(v['description'] ?? '').trim(),
          reference: String(v['reference'] ?? '').trim() || undefined,
          lines: buildMovementLines(v),
        };

        return inject(StockMovementsApi).create(body);
      },
      successToastKey: 'factory.stockMovements.saved',
      embedded: true,
    }),
  ],
})
export class StockMovementFormModal {
  protected readonly quantity = formatQuantity;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    null,
    StockMovementRow
  >;
  protected readonly form = this.store.form as FormGroup;

  private readonly movements = inject(StockMovementsApi);
  private readonly lots = inject(StockLotsApi);
  private readonly items = inject(ItemsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<StockMovementEnums>({
    types: [],
    statuses: [],
    directions: [],
    sources: [],
  });

  /** Mirror of the type control; a FormControl is not a signal. */
  private readonly movementType = signal<StockMovementType | null>(null);

  /** What the chosen item is, so the lot picker and the unit hint can react. */
  private readonly itemHint = signal<ItemHint | null>(null);

  /** Candidate lots, from `/stock-lots/available` — consumed ones already gone. */
  protected readonly lotOptions = signal<StockLotRow[]>([]);

  protected readonly isTransfer = computed(() => this.movementType() === 'transfer');

  /** The directions this type allows, mirrored from the server's own table. */
  private readonly allowed = computed<StockDirection[]>(() => {
    const type = this.movementType();
    return type ? (MOVEMENT_DIRECTIONS[type] ?? []) : [];
  });

  /**
   * Shown only where the user genuinely chooses — which, given a transfer is
   * asked for as a from/to pair, means `adjustment` alone.
   */
  protected readonly directionIsChoice = computed(
    () => !this.isTransfer() && this.allowed().length > 1,
  );

  protected readonly directions = computed(() => this.allowed());

  /** A tracked item must name a lot; an untracked one must not. */
  protected readonly isTracked = computed(() => {
    const tracking = this.itemHint()?.tracking;
    return tracking === 'batch' || tracking === 'reel';
  });

  protected readonly baseUnit = computed(() => this.itemHint()?.baseUomCode ?? '');

  /**
   * Mirror of the direction control — a FormControl is not a signal.
   *
   * `costIsAsked` used to read `form.get('direction').value` inside its
   * `computed`, which is not a signal read, so it never re-ran when only the
   * direction changed. On an adjustment switched from `in` to `out` the unit
   * cost field stayed on screen, the user typed a cost into it, and
   * `buildMovementLines` silently dropped the figure because the line was
   * `out`. The field has to disappear the moment it stops counting.
   */
  private readonly direction = signal<StockDirection>('in');

  /** A cost is stated on the way in only. A transfer states none — it moves. */
  protected readonly costIsAsked = computed(
    () => !this.isTransfer() && this.direction() === 'in',
  );

  constructor() {
    this.movements
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    this.form
      .get('movementType')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((type) => {
        this.movementType.set((type as StockMovementType) ?? null);
        this.applyType();
      });

    this.form
      .get('direction')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((direction) => this.direction.set(direction as StockDirection));
  }

  /**
   * A tracked item must name a lot — so the FORM has to say so, not only the
   * label.
   *
   * The lot picker carried `[required]="true"`, which draws the asterisk and
   * does nothing else: the control had no validator, so Save stayed enabled
   * with no reel chosen and the refusal arrived as a server 422 (`lotRequired`)
   * after the round trip. Toggled with the item, because an untracked item
   * must NOT carry one — the server refuses that too.
   */
  private syncLotRequired(): void {
    const lot = this.form.get('lotId')!;
    if (this.isTracked()) lot.addValidators(Validators.required);
    else lot.removeValidators(Validators.required);
    lot.updateValueAndValidity({ emitEvent: false });
  }

  /**
   * Re-shapes the form for the chosen type.
   *
   * Two things move together and must not drift: the direction (filled in when
   * the type does not offer a choice) and whether the receiving warehouse is
   * required. A `toWarehouseId` left required after switching away from
   * `transfer` blocks a save with no visible control to fix, which is the exact
   * failure this method exists to prevent.
   */
  private applyType(): void {
    const allowed = this.allowed();
    const direction = this.form.get('direction')!;
    const toWarehouse = this.form.get('toWarehouseId')!;

    // A transfer's own line directions are written by `submit`; the control is
    // parked on `out`, which is the side the "from" warehouse names.
    if (this.isTransfer()) {
      direction.setValue('out', { emitEvent: false });
      toWarehouse.addValidators(Validators.required);
    } else {
      if (allowed.length === 1) direction.setValue(allowed[0], { emitEvent: false });
      toWarehouse.removeValidators(Validators.required);
      toWarehouse.setValue(null, { emitEvent: false });
    }
    toWarehouse.updateValueAndValidity({ emitEvent: false });

    // `setValue(…, { emitEvent: false })` above bypasses the valueChanges
    // subscription, so the mirror is written here or it keeps the old direction.
    this.direction.set(direction.value as StockDirection);
  }

  /**
   * Reacts to an item choice: records whether it is tracked, and loads its
   * candidate lots when it is.
   *
   * `(chosed)` fires on a USER pick, which is all this form needs — it has no
   * load path that would patch the control programmatically.
   */
  protected onItemChange(): void {
    const itemId = this.form.get('itemId')!.value as ObjectId | null;

    // A changed item invalidates the lot chosen under the old one.
    this.form.get('lotId')!.setValue(null);
    this.lotOptions.set([]);

    if (!itemId) {
      this.itemHint.set(null);
      this.syncLotRequired();
      return;
    }

    this.items
      .get(itemId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((item) => {
        this.itemHint.set({
          tracking: item?.tracking ?? 'none',
          baseUomCode: item?.baseUom?.symbol ?? item?.baseUom?.code ?? '',
        });
        this.syncLotRequired();
        this.loadLots();
      });
  }

  /** A changed warehouse changes which lots are in it. */
  protected onWarehouseChange(): void {
    this.form.get('lotId')!.setValue(null);
    this.loadLots();
  }

  private loadLots(): void {
    const itemId = this.form.get('itemId')!.value as ObjectId | null;
    const warehouseId = this.form.get('warehouseId')!.value as ObjectId | null;
    if (!itemId || !this.isTracked()) return;

    this.lots
      .available({ itemId, warehouseId: warehouseId ?? undefined })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.lotOptions.set(rows));
  }
}
