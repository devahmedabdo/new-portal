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
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { HasPermDirective } from '@space/core-permissions';
import {
  FormArray,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { switchMap, tap } from 'rxjs';
import { ConfirmService } from '@space/ui-modal';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Loading,
  Option,
  SaControl,
  Select,
  Column,
  Table,
  ToastService,
  TooltipDirective,
} from '@space/ui';

import { LocalizedPipe } from '@space/core-translate';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { PrintingService } from '../../../shared/print/printing.service';
import { ViewField } from '../../../shared/view-field/view-field';
import { formatQuantity } from '../../manufacturing/data-access/manufacturing.models';
import { SalesOrdersApi } from '../data-access/sales.api';
import { MoneyPipe } from '../../../shared/money.pipe';
import {
  isOverDelivered,
  OrderCandidates,
  OrderRequirement,
  canApproveOrder,
  canCancelOrder,
  orderIsEditable,
  orderTone,
  outstandingOf,
  progressOf,
  SalesOrderPayload,
  SalesOrderRow,
} from '../data-access/sales.models';
import { LiveDocumentBanner, liveDocument } from '../../../shared/live-document/live-document';

interface OrderHolder {
  array: FormArray<FormGroup> | null;
  row: SalesOrderRow | null;
}

const ORDER_HOLDER = new InjectionToken<OrderHolder>('sales-order-holder');

function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    itemId: fb.control<ObjectId | null>(null, Validators.required),
    quantity: fb.control<number | null>(null, [
      Validators.required,
      Validators.min(0.001),
    ]),
    // Per BASE unit. Zero is legal: a free sample is a real despatch.
    unitPrice: fb.control<number | null>(0, [Validators.required, Validators.min(0)]),
    /** Millimetres — a requirement, not a description. */
    width: fb.control<number | null>(null),
    requiredDate: fb.control(''),
    notes: fb.control(''),
    // Read-only mirrors of what the server recomputed, so the row can show
    // progress without a second request. Never submitted.
    deliveredQuantity: fb.control<number>(0),
  });
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Write an order — and see what it will take to fill it.
 *
 * ## The two panels are the point of the screen
 *
 * `/requirement` says what is still owed, what is on hand, and which
 * specification is in force **on the order's date**. `/candidates` says which
 * reels could serve one line, each judged against that specification. Neither
 * exists on a draft, because neither means anything until the order does.
 *
 * `toProduce` is deliberately naive — this ERP has no allocation table, so two
 * orders for the same grade both see the same tonnage. The screen labels it as a
 * projection rather than presenting a reservation the ledger cannot enforce.
 *
 * ## Candidates are judged, never filtered
 *
 * A reel that fails a non-critical tolerance, or whose width does not match, is
 * still listed and flagged. Hiding it would leave the clerk wondering where the
 * stock went — and a non-critical failure is a conversation, which in this trade
 * happens weekly.
 *
 * ## An approved order opens read-only
 *
 * The server refuses the PATCH; the correction is cancel-and-re-issue. Offering
 * an edit would be offering a save that fails.
 *
 * ## `deliveredQuantity` is never sent
 *
 * It is recomputed from the posted documents — net of returns — so a value from
 * here would be overwritten on the first recalculation, which is the confusing
 * kind of ignored.
 */
@Component({
  selector: 'app-sales-order-details-page',
  templateUrl: './sales-order-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LiveDocumentBanner,
    DatePipe,
    ReactiveFormsModule,
    TranslocoDirective,
    HasPermDirective,
    Card,
    Loading,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Btn,
    Badge,
    Alert,
    Table,
    Column,
    ViewField,
    LocalizedPipe,
    TooltipDirective,
    MoneyPipe,
  ],
  providers: [
    {
      provide: ORDER_HOLDER,
      useFactory: (): OrderHolder => ({ array: null, row: null }),
    },
    provideFormStore<SalesOrderRow, SalesOrderRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);

        const group = fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          partnerId: fb.control<ObjectId | null>(null, Validators.required),
          orderDate: fb.control(today(), Validators.required),
          requiredDate: fb.control(''),
          warehouseId: fb.control<ObjectId | null>(null),
          reference: fb.control(''),
          deliveryTerms: fb.control(''),
          paymentTerms: fb.control(''),
          notes: fb.control(''),
          lines: fb.array([] as FormGroup[]),
        });

        inject(ORDER_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      /* `paramMap`, not `snapshot` — the router reuses the component. */
      load: () => {
        const fb = inject(NonNullableFormBuilder);
        const holder = inject(ORDER_HOLDER);
        const api = inject(SalesOrdersApi);

        return inject(ActivatedRoute).paramMap.pipe(
          switchMap((params) => api.get(params.get('id') as ObjectId)),
          tap((row) => {
            holder.row = row;
            const array = holder.array;
            if (!array) return;
            // Grown before the patch — `FormArray.patchValue` drops values
            // past the current length.
            const wanted = row.lines?.length ?? 0;
            while (array.length < wanted) array.push(lineGroup(fb));
            while (array.length > wanted) array.removeAt(array.length - 1);
            if (!array.length) array.push(lineGroup(fb));
          }),
        );
      },
      toForm: (row) => ({
              id: row._id,
              code: row.code,
              partnerId: row.partnerId,
              orderDate: row.orderDate ? row.orderDate.slice(0, 10) : today(),
              requiredDate: row.requiredDate ? row.requiredDate.slice(0, 10) : '',
              warehouseId: row.warehouseId ?? null,
              reference: row.reference ?? '',
              deliveryTerms: row.deliveryTerms ?? '',
              paymentTerms: row.paymentTerms ?? '',
              notes: row.notes ?? '',
              lines: (row.lines ?? []).map((line) => ({
                itemId: line.itemId,
                quantity: line.quantity,
                unitPrice: line.unitPrice,
                width: line.width ?? null,
                requiredDate: line.requiredDate
                  ? line.requiredDate.slice(0, 10)
                  : '',
                notes: line.notes ?? '',
                deliveredQuantity: line.deliveredQuantity ?? 0,
              })),
            }),
      submit: (value) => {
        const v = value as any;
        const api = inject(SalesOrdersApi);

        const body: SalesOrderPayload = {
          partnerId: v.partnerId,
          orderDate: String(v.orderDate ?? '').trim() || undefined,
          requiredDate: String(v.requiredDate ?? '').trim() || undefined,
          warehouseId: v.warehouseId || undefined,
          reference: String(v.reference ?? '').trim() || undefined,
          deliveryTerms: String(v.deliveryTerms ?? '').trim() || undefined,
          paymentTerms: String(v.paymentTerms ?? '').trim() || undefined,
          notes: String(v.notes ?? '').trim() || undefined,
          lines: (v.lines ?? [])
            .filter((line: any) => line.itemId && num(line.quantity) !== null)
            .map((line: any) => ({
              itemId: line.itemId,
              quantity: num(line.quantity)!,
              unitPrice: num(line.unitPrice) ?? 0,
              width: num(line.width),
              requiredDate: String(line.requiredDate ?? '').trim() || undefined,
              notes: String(line.notes ?? '').trim() || undefined,
              // `deliveredQuantity` is absent on purpose — see the class note.
            })),
        };

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.salesOrders.saved',
      embedded: true,
    }),
  ],
})
export class SalesOrderDetailsPage {
  private readonly printing = inject(PrintingService);

  protected readonly PERM = PERM;
  protected readonly quantity = formatQuantity;
  protected readonly tone = orderTone;
  protected readonly overDelivered = isOverDelivered;
  protected readonly outstanding = outstandingOf;
  protected readonly progress = progressOf;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    SalesOrderRow,
    SalesOrderRow
  >;
  protected readonly form = this.store.form;

  private readonly holder = inject(ORDER_HOLDER);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(SalesOrdersApi);
  private readonly docApi = inject(SalesOrdersApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly row = signal<SalesOrderRow | null>(null);
  protected readonly busy = signal(false);
  protected readonly loading = computed(() => this.store.status() === 'loading');

  /** The module's own guards, so the page and the list cannot disagree. */
  protected readonly canConfirm = computed(() => {
    const row = this.row();
    return !!row && canApproveOrder(row);
  });

  protected readonly canCancel = computed(() => {
    const row = this.row();
    return !!row && canCancelOrder(row);
  });

  /** `/requirement`, fetched once the order exists. */
  protected readonly requirement = signal<OrderRequirement | null>(null);

  /** `/candidates` for whichever line the clerk opened. */
  protected readonly candidates = signal<OrderCandidates | null>(null);
  protected readonly candidatesFor = signal<number | null>(null);

  private readonly formTick = signal(0);

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }

  /** An approved order refuses the PATCH — offer Cancel, not Edit. */
  protected readonly readOnly = computed(() => {
    const row = this.row();
    return Boolean(row) && !orderIsEditable(row!);
  });

  /** The order's value, recomputed as it is typed. Derived server-side too. */
  protected readonly total = computed(() => {
    this.formTick();
    return this.lines.controls.reduce((sum, line) => {
      const quantity = Number(line.get('quantity')?.value) || 0;
      const price = Number(line.get('unitPrice')?.value) || 0;
      return sum + quantity * price;
    }, 0);
  });

  /**
   * Keeps this page current while somebody else works on the same document —
   * see `liveDocument`. Unsaved edits are never overwritten; the banner asks.
   */
  protected readonly live = liveDocument({
    type: 'erp_sales_orders',
    reload: () => this.store.reload(),
    dirty: () => this.form.dirty,
  });

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.formTick.update((n) => n + 1));

    effect(() => {
      if (this.store.status() !== 'loaded') return;
      const row = this.holder.row;
      if (row && this.row() !== row) {
        this.row.set(row);
        if (!orderIsEditable(row)) this.form.disable({ emitEvent: false });
        this.loadRequirement(row._id);
      }
    });
  }

  /** One line's value, as it is typed. */
  /**
   * The customer's copy.
   *
   * It prints from the id, not from the row in hand: the printer re-reads the
   * detail endpoint, which is what carries `lines[].item` and the whole
   * partner. A list row has fewer fields than the sheet needs, and the missing
   * ones come out blank on paper.
   */
  protected printDoc(): void {
    const row = this.row();
    if (row) this.printing.printSalesOrder(row._id);
  }

  protected lineTotal(index: number): number {
    this.formTick();
    const line = this.lines.at(index);
    if (!line) return 0;
    const quantity = Number(line.get('quantity')?.value) || 0;
    const price = Number(line.get('unitPrice')?.value) || 0;
    return Math.round(quantity * price * 100) / 100;
  }

  /** What the server says this line has had. Read-only, and it can go DOWN. */
  protected delivered(index: number): number {
    this.formTick();
    return Number(this.lines.at(index)?.get('deliveredQuantity')?.value) || 0;
  }

  protected lineOutstanding(index: number): number {
    this.formTick();
    const line = this.lines.at(index);
    return outstandingOf({
      quantity: Number(line?.get('quantity')?.value) || 0,
      deliveredQuantity: this.delivered(index),
    });
  }

  protected lineIsOver(index: number): boolean {
    this.formTick();
    const line = this.lines.at(index);
    return isOverDelivered({
      quantity: Number(line?.get('quantity')?.value) || 0,
      deliveredQuantity: this.delivered(index),
    });
  }

  /** The requirement row that matches a form line, by index. */
  protected requirementFor(index: number) {
    return (this.requirement()?.lines ?? []).find(
      (row) => row.lineIndex === index,
    );
  }

  private loadRequirement(id: string): void {
    this.api
      .requirement(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((requirement) => this.requirement.set(requirement));
  }

  /**
   * Which reels could serve this line.
   *
   * Fetched on demand rather than for every line at once: it runs the customer's
   * specification against every candidate lot, which is real work per line and
   * usually wanted for one.
   */
  protected showCandidates(index: number): void {
    const row = this.row();
    if (!row) return;

    if (this.candidatesFor() === index) {
      this.candidatesFor.set(null);
      this.candidates.set(null);
      return;
    }

    this.candidatesFor.set(index);
    this.candidates.set(null);
    this.api
      .candidates(row._id, index)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => this.candidates.set(result));
  }

  protected addLine(): void {
    if (!this.readOnly()) this.lines.push(lineGroup(this.fb));
  }

  /** The server requires at least one line, so the last one cannot go. */
  protected removeLine(index: number): void {
    if (!this.readOnly() && this.lines.length > 1) this.lines.removeAt(index);
  }
  // ── lifecycle actions ─────────────────────────────────────────────────────

  /** Commits the order to the customer: after this it is what was promised. */
  protected confirmOrder(): void {
    this.act(
      {
        titleKey: 'factory.salesOrders.confirmTitle',
        messageKey: 'factory.salesOrders.confirmMessage',
        color: 'success',
      },
      (id) => this.docApi.approve(id),
      'factory.salesOrders.confirmed',
      'check-mark',
      'success',
    );
  }

  /** Refused server-side once anything has been despatched against it. */
  protected cancelOrder(): void {
    this.act(
      {
        titleKey: 'factory.salesOrders.cancelTitle',
        messageKey: 'factory.salesOrders.cancelMessage',
        color: 'error',
      },
      (id) => this.docApi.cancel(id),
      'factory.salesOrders.cancelled',
      'x',
      'error',
    );
  }

  /**
   * A transition the user has to agree to, run BY the dialog that asks.
   *
   * Handing the request over is what puts the spinner on the confirm button and
   * keeps the dialog open — with the reason on it — when the server refuses.
   */
  private act(
    keys: { titleKey: string; messageKey: string; color: 'success' | 'error' | 'warning' },
    request: (id: ObjectId) => import('rxjs').Observable<unknown>,
    toastKey: string,
    icon: string,
    type: 'success' | 'error' | 'warning',
  ): void {
    const row = this.row();
    if (!row || this.busy()) return;

    void this.confirm
      .ask({
        ...keys,
        action: () => request(row._id).pipe(takeUntilDestroyed(this.destroyRef)) as never,
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({ icon, type, message: this.transloco.translate(toastKey) });
        // Reload: the transition stamps figures the form cannot produce, and
        // the whole view switches to the record.
        this.store.reload();
      });
  }

  protected removeDoc(): void {
    const row = this.row();
    if (!row) return;

    void this.confirm
      .ask({
        titleKey: 'factory.salesOrders.deleteTitle',
        messageKey: 'factory.salesOrders.deleteMessage',
        color: 'error',
        action: () => this.docApi.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          type: 'error',
          message: this.transloco.translate('factory.salesOrders.deleted'),
        });
        void this.router.navigate(['/sales/sales-orders']);
      });
  }
}
