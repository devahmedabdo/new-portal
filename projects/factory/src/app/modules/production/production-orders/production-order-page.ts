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
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { HasPermDirective } from '@space/core-permissions';
import { CacheService } from '@space/core-http';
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
  Loading,
  Option,
  SaControl,
  Select,
  Table,
  Column,
  ToastService,
} from '@space/ui';
import { switchMap, tap } from 'rxjs';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { ViewField } from '../../../shared/view-field/view-field';
import {
  formatPercent,
  formatQuantity,
} from '../../manufacturing/data-access/manufacturing.models';
import { ProductionOrdersApi } from '../data-access/production.api';
import {
  canCancelOrder,
  canReleaseOrder,
  isOverProduced,
  orderIsEditable,
  orderProgress,
  orderTone,
  ProductionOrderPayload,
  ProductionOrderRow,
  ProductionPlan,
  progressBarWidth,
} from '../data-access/production.models';
import { LiveDocumentBanner, liveDocument } from '../../../shared/live-document/live-document';

/** Carries the loaded row out of the `load` factory — the house pattern. */
interface OrderHolder {
  row: ProductionOrderRow | null;
}

const ORDER_HOLDER = new InjectionToken<OrderHolder>('production-order-holder');

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * An instant in the shape `sa-datepicker` both emits and reads back.
 *
 * LOCAL `yyyy-MM-dd'T'HH:mm:ss`, never `toISOString()`: the picker writes local
 * time through its `format`, so seeding it with a UTC string shifts every
 * loaded value by the timezone offset and the form cannot round-trip what it
 * would itself save.
 */
function toLocalDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

function toLocalDate(value: string | null | undefined): string {
  return value ? toLocalDateTime(value).slice(0, 10) : '';
}

/**
 * One production order, whole (`/production/production-orders/:id`).
 *
 * ## Why this is a page and not the modal it replaced
 *
 * An order is raised by whoever took the sale — product, line, quantity, and
 * nothing else — and finished by whoever runs the line: the start time, the
 * shift, the receiving warehouse, the sheet targets. That second job needs the
 * scaled recipe on screen beside the fields, plus the lifecycle actions, and it
 * is done hours later by a different person. A modal holding all of it was one
 * dialog doing two jobs, and it was too tall to read on a shop-floor screen.
 *
 * ## A record you cannot edit is rendered as TEXT
 *
 * Once an order is released it is what the line was told to make, and the
 * server refuses the PATCH; cancelled and completed are the same. Showing
 * disabled inputs for those would keep inviting a click that cannot work — so
 * the whole form is replaced by a definition list. The difference between "you
 * may not edit this" and "this is a record" is the difference between a screen
 * that argues with you and one that informs you.
 *
 * ## The date is not decoration — it picks the formula
 *
 * `orderDate` is what the server resolves the recipe from, so the plan panel is
 * re-read after every save: a planner who moves a date and sees the same
 * numbers will assume nothing happened.
 */
@Component({
  selector: 'app-production-order-page',
  templateUrl: './production-order-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LiveDocumentBanner,
    ReactiveFormsModule,
    TranslocoDirective,
    DatePipe,
    LocalizedPipe,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Table,
    Column,
    Option,
    Datepicker,
    Card,
    Badge,
    Btn,
    Alert,
    Loading,
    ViewField,
    HasPermDirective,
  ],
  providers: [
    { provide: ORDER_HOLDER, useFactory: (): OrderHolder => ({ row: null }) },
    provideFormStore<ProductionOrderRow, ProductionOrderRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          code: fb.control(''),
          productId: fb.control<ObjectId | null>(null, Validators.required),
          productionLineId: fb.control<ObjectId | null>(null, Validators.required),
          targetQuantity: fb.control<number | null>(null, [
            Validators.required,
            Validators.min(0.000001),
          ]),
          orderDate: fb.control('', Validators.required),
          plannedStart: fb.control(''),
          plannedEnd: fb.control(''),
          shiftId: fb.control<ObjectId | null>(null),
          warehouseId: fb.control<ObjectId | null>(null),
          grade: fb.control(''),
          targetGsm: fb.control<number | null>(null),
          targetWidth: fb.control<number | null>(null),
          notes: fb.control(''),
        });
      },
      /*
       * `paramMap`, not `snapshot`.
       *
       * The page can navigate to itself — the previous/next order, or a link
       * from the bell — and the router reuses the component, so a snapshot goes
       * on showing the first id while the URL says another.
       */
      load: () => {
        const holder = inject(ORDER_HOLDER);
        const api = inject(ProductionOrdersApi);

        return inject(ActivatedRoute).paramMap.pipe(
          switchMap((params) => api.get(params.get('id') as ObjectId)),
          tap((row) => (holder.row = row)),
        );
      },
      toForm: (row) => ({
        code: row.code ?? '',
        productId: row.productId,
        productionLineId: row.productionLineId,
        targetQuantity: row.targetQuantity,
        orderDate: toLocalDate(row.orderDate),
        // Datetime, not a date: a planned start of 06:00 and one of 18:00 are
        // different shifts, and slicing to ten characters made them identical.
        plannedStart: toLocalDateTime(row.plannedStart),
        plannedEnd: toLocalDateTime(row.plannedEnd),
        shiftId: row.shiftId ?? null,
        warehouseId: row.warehouseId ?? null,
        grade: row.grade ?? '',
        targetGsm: row.targetGsm ?? null,
        targetWidth: row.targetWidth ?? null,
        notes: row.notes ?? '',
      }),
      submit: (value) => {
        const v = value as Record<string, unknown>;
        const holder = inject(ORDER_HOLDER);
        const api = inject(ProductionOrdersApi);

        const body: ProductionOrderPayload = {
          productId: v['productId'] as ObjectId,
          productionLineId: v['productionLineId'] as ObjectId,
          targetQuantity: num(v['targetQuantity'])!,
          orderDate: String(v['orderDate'] ?? '').trim() || undefined,
          plannedStart: String(v['plannedStart'] ?? '').trim() || undefined,
          plannedEnd: String(v['plannedEnd'] ?? '').trim() || undefined,
          shiftId: (v['shiftId'] as ObjectId) || undefined,
          warehouseId: (v['warehouseId'] as ObjectId) || undefined,
          grade: String(v['grade'] ?? '').trim() || undefined,
          targetGsm: num(v['targetGsm']),
          targetWidth: num(v['targetWidth']),
          notes: String(v['notes'] ?? '').trim() || undefined,
        };

        const code = String(v['code'] ?? '').trim().toUpperCase();
        if (code) body.code = code;

        return api.update(holder.row!._id, body);
      },
      successToastKey: 'factory.productionOrders.saved',
      embedded: true,
    }),
  ],
})
export class ProductionOrderPage {
  protected readonly PERM = PERM;
  protected readonly quantity = formatQuantity;
  protected readonly percent = formatPercent;
  protected readonly tone = orderTone;
  protected readonly progress = orderProgress;
  protected readonly barWidth = progressBarWidth;
  protected readonly overProduced = isOverProduced;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    ProductionOrderRow,
    ProductionOrderRow
  >;
  protected readonly form = this.store.form;

  private readonly holder = inject(ORDER_HOLDER);
  private readonly api = inject(ProductionOrdersApi);
  private readonly cache = inject(CacheService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * The loaded row.
   *
   * `FormStore` exposes the form, not the record behind it, so the row is
   * carried out of the `load` factory on the injected holder and published from
   * an effect on `status()`. A `queueMicrotask` here would fire before the
   * request returns and read `null` for ever.
   */
  protected readonly row = signal<ProductionOrderRow | null>(null);

  protected readonly plan = signal<ProductionPlan | null>(null);
  protected readonly planLoaded = signal(false);
  protected readonly busy = signal(false);

  /** Lookup labels the row does not carry — it populates only product and line. */
  protected readonly shiftLabel = signal<string | null>(null);
  protected readonly warehouseLabel = signal<string | null>(null);

  protected readonly loading = computed(() => this.store.status() === 'loading');

  /** A released, completed or cancelled order is a record, not a draft. */
  protected readonly readOnly = computed(() => {
    const row = this.row();
    return !row || !orderIsEditable(row);
  });

  /**
   * A released order with no warehouse — the trap this warning exists for.
   *
   * `warehouseId` is optional on the order, and every run against it falls back
   * to it (`warehouseFor`: the line's warehouse, then the order's). With
   * neither, the stock ledger refuses the movement outright — and by then the
   * order is PAST DRAFT and the server refuses the PATCH that would add one, so
   * there is no way to fix it but cancelling the whole order.
   *
   * Read from the loaded row rather than the form: the form is disabled once
   * released, and this has to keep answering afterwards.
   */
  protected readonly noWarehouse = computed(() => {
    const row = this.row();
    return !!row && !row.warehouseId;
  });

  protected readonly canRelease = computed(() => {
    const row = this.row();
    return !!row && canReleaseOrder(row);
  });

  protected readonly canCancel = computed(() => {
    const row = this.row();
    return !!row && canCancelOrder(row);
  });

  /**
   * Keeps this page current while somebody else works on the same document —
   * see `liveDocument`. Unsaved edits are never overwritten; the banner asks.
   */
  protected readonly live = liveDocument({
    type: 'erp_production_orders',
    reload: () => this.store.reload(),
    dirty: () => this.form.dirty,
  });

  constructor() {
    effect(() => {
      if (this.store.status() !== 'loaded') return;

      const row = this.holder.row;
      if (!row || row._id === this.row()?._id) return;

      this.row.set(row);
      this.loadPlan(row._id);
      this.resolveLookupLabels(row);
    });
  }

  // ── the scaled recipe ────────────────────────────────────────────────────

  private loadPlan(id: ObjectId): void {
    this.planLoaded.set(false);

    this.api
      .plan(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (plan) => {
          this.plan.set(plan);
          this.planLoaded.set(true);
        },
        // A product with no active recipe is not an error — a trial or repair
        // job has no formula, and the order is still real.
        error: () => {
          this.plan.set(null);
          this.planLoaded.set(true);
        },
      });
  }

  /**
   * Names for the shift and the warehouse.
   *
   * The server populates `product` and `productionLine` but not these two, so
   * the read-only view would otherwise show a blank where a name belongs. Read
   * through the cache the pickers already use, so this costs nothing once the
   * lists are warm.
   */
  private resolveLookupLabels(row: ProductionOrderRow): void {
    this.shiftLabel.set(null);
    this.warehouseLabel.set(null);

    if (row.shiftId) this.lookupLabel('shifts', row.shiftId, this.shiftLabel);
    if (row.warehouseId) {
      this.lookupLabel('warehouses', row.warehouseId, this.warehouseLabel);
    }
  }

  private lookupLabel(
    name: string,
    id: ObjectId,
    target: { set: (value: string | null) => void },
  ): void {
    this.cache
      .get_data<{ _id: ObjectId; label: string }[]>({ name })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          const match = (rows ?? []).find((r) => String(r._id) === String(id));
          // A `/lookup` is capped at 50 rows, so a value outside that window
          // simply has no name here. The dash is honest; an id would not be.
          target.set(match?.label ?? null);
        },
        error: () => target.set(null),
      });
  }

  // ── lifecycle actions ────────────────────────────────────────────────────

  protected release(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    /*
     * The warning goes in the CONFIRM, not in a banner beside it.
     *
     * Releasing is the moment the omission becomes permanent — the server
     * refuses every later PATCH — so the consequence belongs in the dialog the
     * user has to approve, where it cannot be scrolled past.
     */
    this.confirmed(
      {
        titleKey: 'factory.productionOrders.releaseTitle',
        messageKey: this.noWarehouse()
          ? 'factory.productionOrders.releaseNoWarehouse'
          : 'factory.productionOrders.releaseMessage',
        color: this.noWarehouse() ? 'warning' : 'success',
      },
      () => this.api.release(row._id),
      'factory.productionOrders.released',
      'check-mark',
      'success',
    );
  }

  protected cancel(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    this.confirmed(
      {
        titleKey: 'factory.productionOrders.cancelTitle',
        messageKey: 'factory.productionOrders.cancelMessage',
        color: 'warning',
      },
      () => this.api.cancel(row._id),
      'factory.productionOrders.cancelled',
      'x',
      'warning',
    );
  }

  /**
   * A transition the user has to agree to, run BY the dialog that asks.
   *
   * Handing the request over is what puts the spinner on the confirm button and
   * keeps the dialog open — with the reason on it — when the server refuses.
   * Running it after `ask()` resolved instead left the dialog gone before the
   * request had left, and a refusal landed on a screen with nothing to say.
   *
   * `ask` resolves only whether it worked, so the updated order is caught on the
   * way past: the header reads its status, and the page has no other copy.
   */
  private confirmed(
    keys: { titleKey: string; messageKey: string; color: 'success' | 'warning' },
    action: () => ReturnType<ProductionOrdersApi['release']>,
    toastKey: string,
    icon: string,
    type: 'success' | 'warning',
  ): void {
    let updated: ProductionOrderRow | null = null;

    void this.confirm
      .ask({
        ...keys,
        action: () =>
          action().pipe(
            tap((row) => (updated = row)),
            takeUntilDestroyed(this.destroyRef),
          ),
      })
      .then((done) => {
        if (!done || !updated) return;
        this.holder.row = updated;
        this.row.set(updated);
        this.store.reload();
        this.toaster.show({
          icon,
          type,
          message: this.transloco.translate(toastKey),
        });
      });
  }

}
