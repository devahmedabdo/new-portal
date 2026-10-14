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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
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
  Icon,
  Kpi,
  Loading,
  MenuItem,
  Option,
  Popup,
  SaControl,
  Select,
  Table,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import { switchMap, tap } from 'rxjs';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { ViewField } from '../../../shared/view-field/view-field';
import { PurchaseOrdersApi } from '../data-access/purchasing.api';
import {
  canApproveOrder,
  canCancelOrder,
  formatQuantity,
  orderIsEditable,
  orderIsReceivable,
  orderProgress,
  orderTone,
  PurchaseOrderPayload,
  PurchaseOrderRow,
} from '../data-access/purchasing.models';
import { PrintingService } from '../../../shared/print/printing.service';
import { MoneyPipe } from '../../../shared/money.pipe';
import { LiveDocumentBanner, liveDocument } from '../../../shared/live-document/live-document';

/**
 * Carries the lines `FormArray` and the loaded row out of the two factories.
 *
 * `FormArray.patchValue` silently drops values past the array's length, so it
 * has to be GROWN before the patch — and `FormStore` exposes the form, not the
 * record behind it, which this screen needs for the received quantities and the
 * lifecycle.
 */
interface OrderHolder {
  array: FormArray<FormGroup> | null;
  row: PurchaseOrderRow | null;
}

const ORDER_HOLDER = new InjectionToken<OrderHolder>('purchase-order-details-holder');

/**
 * One line.
 *
 * `quantity` and `unitPrice` here are what the BUYER types, in
 * `enteredUomId` — the unit the supplier quotes. The server converts them into
 * the base pair it stores. The old form typed base figures directly, which is
 * why the unit badge beside the field could disagree with the value in it.
 */
function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    itemId: fb.control<ObjectId | null>(null, Validators.required),
    /** The unit the two figures below are in. Defaults to the item's own. */
    enteredUomId: fb.control<ObjectId | null>(null),
    quantity: fb.control<number | null>(null, [
      Validators.required,
      Validators.min(0.001),
    ]),
    unitPrice: fb.control<number | null>(null, [
      Validators.required,
      Validators.min(0),
    ]),
    notes: fb.control(''),
  });
}

function num(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * One purchase order, whole (`/purchasing/purchase-orders/:id`).
 *
 * ## Why this is a page and not the modal it replaced
 *
 * Raising an order is a supplier and a line; finishing one is the buyer's job —
 * the rest of the lines with a running total beside them, the delivery warehouse,
 * the supplier's own reference. And reading an approved one is a third job again:
 * what was ordered against what has actually arrived. The old dialog did all
 * three, and its line grid carried an 832-pixel minimum width inside a modal.
 *
 * ## The progress bar is NOT clamped at 100%
 *
 * An over-delivered order is normal here: recovered paper arrives by the
 * truckload and a load is whatever the weighbridge says. Clamping would hide the
 * variance, which is precisely what a buyer opens this screen to see — so the
 * figure is the true one and only the bar's CSS width is capped.
 *
 * ## `receivedQuantity` can go DOWN
 *
 * It is recomputed from the posted receipts after every post **and every
 * reverse**, so an order can move from `received` back to `partially_received`.
 * Nothing here treats progress as monotonic.
 *
 * ## The useful action on an approved order is *Receive*
 *
 * Not *Edit* — an approved order is what the supplier was told, and the server
 * refuses the PATCH. So an approved order renders as a record, and the action
 * that leads anywhere opens a goods receipt pre-filled from it.
 */
@Component({
  selector: 'app-purchase-order-details-page',
  templateUrl: './purchase-order-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LiveDocumentBanner,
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
    Popup,MenuItem,Icon
  ],
  providers: [
    {
      provide: ORDER_HOLDER,
      useFactory: (): OrderHolder => ({ array: null, row: null }),
    },
    provideFormStore<PurchaseOrderRow, PurchaseOrderRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          partnerId: fb.control<ObjectId | null>(null, Validators.required),
          orderDate: fb.control('', Validators.required),
          expectedDate: fb.control(''),
          warehouseId: fb.control<ObjectId | null>(null),
          reference: fb.control(''),
          notes: fb.control(''),
          lines: fb.array([lineGroup(fb)]),
        });

        inject(ORDER_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      /* `paramMap`, not `snapshot` — the router reuses the component. */
      load: () => {
        const fb = inject(NonNullableFormBuilder);
        const holder = inject(ORDER_HOLDER);
        const api = inject(PurchaseOrdersApi);

        return inject(ActivatedRoute).paramMap.pipe(
          switchMap((params) => api.get(params.get('id') as ObjectId)),
          tap((row) => {
            holder.row = row;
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
        partnerId: row.partnerId,
        orderDate: String(row.orderDate).slice(0, 10),
        expectedDate: row.expectedDate ? String(row.expectedDate).slice(0, 10) : '',
        warehouseId: row.warehouseId ?? null,
        reference: row.reference ?? '',
        notes: row.notes ?? '',
        /*
         * The ENTERED figures, falling back to the base ones.
         *
         * A line saved as "25 tons" stores `quantity: 25000`. Loading that into
         * a field labelled in tons would show the buyer 25,000 tons — and
         * saving it again would multiply by the factor a second time. The
         * fallback covers every line written before the entered pair existed,
         * which really is in base units.
         */
        lines: (row.lines ?? []).map((line) => ({
          itemId: line.itemId,
          enteredUomId: line.enteredUomId ?? null,
          quantity: line.enteredQuantity ?? line.quantity,
          unitPrice: line.enteredUnitPrice ?? line.unitPrice,
          notes: line.notes ?? '',
        })),
      }),
      submit: (value) => {
        const v = value as Record<string, any>;
        const holder = inject(ORDER_HOLDER);

        const body: PurchaseOrderPayload = {
          partnerId: v['partnerId'],
          orderDate: v['orderDate'],
          expectedDate: v['expectedDate'] || undefined,
          warehouseId: v['warehouseId'] || undefined,
          reference: String(v['reference'] ?? '').trim() || undefined,
          notes: String(v['notes'] ?? '').trim() || undefined,
          lines: (v['lines'] ?? [])
            // A row added and left blank is dropped rather than reported as a
            // validation error the user did not ask for.
            .filter((line: any) => line.itemId)
            .map((line: any) => {
              const typedQuantity = num(line.quantity) ?? 0;
              const typedPrice = num(line.unitPrice) ?? 0;

              /*
               * The entered pair is sent as well as the base one.
               *
               * `quantity` and `unitPrice` stay in the payload because the
               * server's schema requires them and still uses them when no unit
               * is named. When one IS named the server overrides both from the
               * entered figures, so what is sent here is the typed value in
               * either case — never a conversion done on the client, which is
               * the arithmetic this deliberately does not duplicate.
               */
              return {
                itemId: line.itemId,
                quantity: typedQuantity,
                unitPrice: typedPrice,
                ...(line.enteredUomId
                  ? {
                      enteredUomId: line.enteredUomId,
                      enteredQuantity: typedQuantity,
                      enteredUnitPrice: typedPrice,
                    }
                  : {}),
                ...(String(line.notes ?? '').trim()
                  ? { notes: String(line.notes).trim() }
                  : {}),
              };
            }),
        };

        return inject(PurchaseOrdersApi).update(holder.row!._id, body);
      },
      successToastKey: 'factory.purchaseOrders.saved',
      embedded: true,
    }),
  ],
})
export class PurchaseOrderDetailsPage {
  protected readonly PERM = PERM;

  /**
   * The line grid's column track, declared once and used by all three rows.
   *
   * A `<table>` kept the header, the lines and the total aligned for free; a
   * grid only does when every row is laid out on the SAME track — so it is one
   * constant rather than three copies that can drift apart. Interpolated into
   * `class` rather than bound with `[class]`, so it merges with each row's own
   * classes without argument.
   *
   * `auto` on the last column is the remove button: it takes what it needs and
   * the four data columns share the rest.
   */
  protected readonly LINE_GRID =
    'grid grid-cols-[minmax(14rem,2fr)_minmax(9rem,1fr)_minmax(9rem,1fr)_minmax(8rem,1fr)_60px] gap-x-3';

  /**
   * The units this line may be typed in: the item's own two.
   *
   * Not the whole `units` catalogue. `ErpItemsService` enforces that
   * `purchaseUomId` shares the base unit's dimension, so these two are exactly
   * the units the server will accept — offering anything else is offering a
   * pick the save refuses with a dimension error.
   *
   * Both come off the lookup row already populated, so this costs no request.
   * Purchase unit first: it is what the supplier quotes, and what this line is
   * usually typed in.
   */
  protected unitOptions(item: any): { _id: string; label: string }[] {
    const seen = new Map<string, string>();
    for (const uom of [item?.purchaseUomId, item?.baseUomId]) {
      if (uom && typeof uom === 'object' && uom._id) {
        seen.set(String(uom._id), uom.symbol || uom.code || '');
      }
    }
    return [...seen].map(([_id, label]) => ({ _id, label }));
  }

  /**
   * The chosen unit's symbol, for the popup's trigger.
   *
   * The trigger IS the label on the quantity field, so it has to name the unit
   * the figure is actually in — a static "units" caption there would be the
   * same disagreement between label and value that this whole change removed.
   *
   * A dash while no item is picked: there is no unit to name yet, and an empty
   * trigger is not a thing anybody can see is clickable.
   */
  protected unitLabel(item: any, uomId: unknown): string {
    if (uomId) {
      const match = this.unitOptions(item).find((unit) => unit._id === String(uomId));
      if (match) return match.label;
    }

    /*
     * No unit recorded means the figure IS in the item's base unit — that is
     * what every line written before the entered pair existed holds, and what
     * the server still stores for a line that names none.
     *
     * So the trigger says `KG` rather than a dash. A dash would be the same
     * unlabelled number this change set out to remove, and it would leave the
     * buyer to guess which unit an old order was typed in.
     */
    const base = item?.baseUomId;
    if (base && typeof base === 'object') return base.symbol || base.code || '—';
    return '—';
  }

  /**
   * Keep the line's unit valid for the item it now names.
   *
   * Resolved from the control rather than from `selectedData()`, because this
   * runs on `(chosed)` and the two are set in an order this screen should not
   * depend on. A unit the new item cannot use is replaced rather than left to
   * fail on save — and a unit the buyer chose deliberately is kept when it is
   * still valid.
   */
  protected onItemPicked(index: number, rows: readonly any[]): void {
    const line = this.lines.at(index) as FormGroup | undefined;
    const control = line?.get('enteredUomId');
    if (!line || !control) return;

    const itemId = line.get('itemId')?.value;
    const row = (rows ?? []).find((option) => String(option?._id) === String(itemId));
    const options = this.unitOptions(row);

    if (!options.some((option) => option._id === String(control.value))) {
      control.setValue(options[0]?._id ?? null);
    }
  }
  protected readonly quantity = formatQuantity;
  protected readonly tone = orderTone;
  protected readonly progress = orderProgress;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    PurchaseOrderRow,
    PurchaseOrderRow
  >;
  protected readonly form = this.store.form;

  private readonly holder = inject(ORDER_HOLDER);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(PurchaseOrdersApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly printing = inject(PrintingService);

  protected readonly row = signal<PurchaseOrderRow | null>(null);
  protected readonly busy = signal(false);


  /**
   * Item codes for the read-only line table.
   *
   * A line carries `itemId` and nothing else — the editable view gets its names
   * from the pickers, the record view has none. Resolved per DISTINCT id rather
   * than through the lookup cache, which is capped at 50 rows.
   */

  protected readonly loading = computed(() => this.store.status() === 'loading');

  /** An approved order is what the supplier was told; the server refuses PATCH. */
  protected readonly readOnly = computed(() => {
    const row = this.row();
    return !row || !orderIsEditable(row);
  });

  protected readonly canApprove = computed(() => {
    const row = this.row();
    return !!row && canApproveOrder(row);
  });

  protected readonly canCancel = computed(() => {
    const row = this.row();
    return !!row && canCancelOrder(row);
  });

  protected readonly canReceive = computed(() => {
    const row = this.row();
    return !!row && orderIsReceivable(row);
  });

  /** The true figure. Only the bar's width is capped — see the class note. */
  protected readonly progressPercent = computed(() => {
    const row = this.row();
    return row ? this.progress(row) : 0;
  });

  protected readonly overDelivered = computed(() => this.progressPercent() > 100);
  protected readonly barWidth = computed(() => Math.min(100, this.progressPercent()));

  protected readonly documentLines = computed(() => this.row()?.lines ?? []);
  protected readonly lineCount = computed(() => this.documentLines().length);

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }

  /**
   * The order total, live, so the buyer sees it before saving.
   *
   * A `FormArray` is not a signal, so everything derived from the lines reads
   * this mirror — a `computed` over `lines.controls` evaluates once and never
   * again.
   */
  private readonly formValue = signal<Record<string, any>>({});

  protected readonly total = computed(() => {
    const lines = (this.formValue()['lines'] ?? []) as Record<string, unknown>[];
    const sum = lines.reduce((running, line) => {
      const quantity = num(line['quantity']) ?? 0;
      const price = num(line['unitPrice']) ?? 0;
      return running + quantity * price;
    }, 0);
    return Math.round(sum * 100) / 100;
  });

  /**
   * Keeps this page current while somebody else works on the same document —
   * see `liveDocument`. Unsaved edits are never overwritten; the banner asks.
   */
  protected readonly live = liveDocument({
    type: 'erp_purchase_orders',
    reload: () => this.store.reload(),
    dirty: () => this.form.dirty,
  });

  constructor() {

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.formValue.set(this.form.getRawValue() as Record<string, any>));

    effect(() => {
      if (this.store.status() !== 'loaded') return;

      const row = this.holder.row;
      if (!row || row === this.row()) return;

      this.row.set(row);
      this.formValue.set(this.form.getRawValue() as Record<string, any>);
    });
  }


  /**
   * The base unit's symbol for a picked item — `KG`, `م²`.
   *
   * Takes the ROW, from `<sa-select>`'s own `selectedData()`. Nothing is
   * fetched: the items lookup declares `baseUomId` in `meta_fields` and
   * populates it (`{ path: 'baseUomId', select: 'name code symbol' }`), so the
   * symbol arrives with the option list. And nothing is searched here either —
   * the control memoises the row, so this stays O(1) per line instead of a
   * `find()` over every option on every change-detection pass.
   *
   * It is the BASE unit deliberately: `quantity` on a line is in the item's base
   * unit — that is what `baseUnitHint` beside it says — while `enteredUomId` is
   * the unit the buyer typed in. Showing the entered one here would label the
   * figure with a unit it is not expressed in.
   */
  protected baseUnitSymbol(item: any): string {
    const uom = item?.baseUomId;
    // Populated by the lookup's relation; a bare id if that relation is dropped.
    if (!uom || typeof uom !== 'object') return '';
    return uom.symbol || uom.code || '';
  }

  /** One line's value, for the row. */
  protected lineTotal(index: number): number {
    const lines = (this.formValue()['lines'] ?? []) as Record<string, unknown>[];
    const line = lines[index] ?? {};
    const quantity = num(line['quantity']) ?? 0;
    const price = num(line['unitPrice']) ?? 0;
    return Math.round(quantity * price * 100) / 100;
  }

  protected addLine(): void {
    this.lines.push(lineGroup(this.fb));
  }

  /** One line must remain, or the form has nothing to submit. */
  protected removeLine(index: number): void {
    if (this.lines.length <= 1) return;
    this.lines.removeAt(index);
  }

  // ── lifecycle actions ─────────────────────────────────────────────────────

  /**
   * Commits the order to the supplier.
   *
   * Confirmed, and the message says what it commits: after this the order cannot
   * be edited, and receipts may be booked against its prices. Handing the request
   * to the dialog is what puts the spinner on its button and keeps a refusal on
   * screen.
   */
  protected approve(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    this.run(
      {
        titleKey: 'factory.purchaseOrders.approveTitle',
        messageKey: 'factory.purchaseOrders.approveMessage',
        color: 'success',
      },
      () => this.api.approve(row._id),
      'factory.purchaseOrders.approved',
      'check-mark',
      'success',
    );
  }

  /** Refused server-side once anything has been received. */
  protected cancel(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    this.run(
      {
        titleKey: 'factory.purchaseOrders.cancelTitle',
        messageKey: 'factory.purchaseOrders.cancelMessage',
        color: 'error',
      },
      () => this.api.cancel(row._id),
      'factory.purchaseOrders.cancelled',
      'x',
      'error',
    );
  }

  private run(
    keys: { titleKey: string; messageKey: string; color: 'success' | 'error' | 'warning' },
    action: () => ReturnType<PurchaseOrdersApi['approve']>,
    toastKey: string,
    icon: string,
    type: 'success' | 'error' | 'warning',
  ): void {
    void this.confirm
      .ask({
        ...keys,
        action: () => action().pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({ icon, type, message: this.transloco.translate(toastKey) });
        // Reload rather than patch: approving stamps who and when, and the whole
        // form has to switch to the record view.
        this.store.reload();
      });
  }

  /**
   * Rebuilds the received quantities from the posted receipts.
   *
   * Idempotent, so it is offered as a repair rather than hidden: an order whose
   * figures look wrong after a crash between two writes is fixed by pressing
   * this, and pressing it twice changes nothing.
   */
  protected recalculate(): void {
    const row = this.row();
    if (!row) return;

    this.api
      .recalculate(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'reload',
          type: 'success',
          message: this.transloco.translate('factory.purchaseOrders.recalculated'),
        });
        this.store.reload();
      });
  }

  /**
   * Opens a goods receipt pre-filled from this order.
   *
   * The actual next step on an approved order, and the reason *Edit* is not
   * offered there.
   */
  protected receive(): void {
    const row = this.row();
    if (!row) return;
    void this.router.navigate(['/purchasing/goods-receipts'], {
      queryParams: { receipt: 'new', fromOrder: row._id },
    });
  }

  protected remove(): void {
    const row = this.row();
    if (!row) return;

    void this.confirm
      .ask({
        titleKey: 'factory.purchaseOrders.deleteTitle',
        messageKey: 'factory.purchaseOrders.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          type: 'error',
          message: this.transloco.translate('factory.purchaseOrders.deleted'),
        });
        void this.router.navigate(['/purchasing/purchase-orders']);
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
    if (row) this.printing.printPurchaseOrder(row._id);
  }

}
