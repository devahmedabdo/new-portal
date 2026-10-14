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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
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
import { forkJoin, switchMap, tap } from 'rxjs';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { ViewField } from '../../../shared/view-field/view-field';
import { ItemsApi } from '../../inventory/data-access/inventory.api';
import { WeighingTicketsApi } from '../../devices/data-access/devices.api';
import { WeighingTicketRow } from '../../devices/data-access/devices.models';
import { GoodsReceiptsApi } from '../data-access/purchasing.api';
import {
  acceptedOf,
  canReverseReceipt,
  formatQuantity,
  GoodsReceiptPayload,
  GoodsReceiptRow,
  isOverrun,
  netWeightOf,
  receiptIsEditable,
  receiptTone,
  WEIGHT_TOLERANCE_KG,
} from '../data-access/purchasing.models';
import { PrintingService } from '../../../shared/print/printing.service';
import { MoneyPipe } from '../../../shared/money.pipe';
import { LiveDocumentBanner, liveDocument } from '../../../shared/live-document/live-document';

interface ReceiptHolder {
  array: FormArray<FormGroup> | null;
  row: GoodsReceiptRow | null;
}

const RECEIPT_HOLDER = new InjectionToken<ReceiptHolder>('goods-receipt-details-holder');

function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    itemId: fb.control<ObjectId | null>(null, Validators.required),
    receivedQuantity: fb.control<number | null>(null, [
      Validators.required,
      Validators.min(0.001),
    ]),
    deductionQuantity: fb.control<number | null>(null),
    rejectedQuantity: fb.control<number | null>(null),
    rejectionReason: fb.control(''),
    moisture: fb.control<number | null>(null),
    unitPrice: fb.control<number | null>(null),
    warehouseId: fb.control<ObjectId | null>(null, Validators.required),
    supplierLotNo: fb.control(''),
    notes: fb.control(''),
  });
}

function num(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * One goods receipt, whole (`/purchasing/goods-receipts/:id`).
 *
 * ## Why this is a page and not the modal it replaced
 *
 * A delivery is not keyed in one sitting. The truck is booked in at the gate; it
 * is weighed loaded, tipped, weighed empty; the load is graded and the deductions
 * agreed. Those are separate moments, and the old dialog demanded all of them at
 * once — which is how a deduction nobody had agreed yet got keyed as zero, and a
 * supplier got paid for water.
 *
 * So the gate opens the receipt ({@link GoodsReceiptFormModal}, three fields) and
 * everything the weighbridge and the grader establish is recorded here.
 *
 * ## The four quantities: three inputs, one derived
 *
 * ```
 *   received − deduction − rejected = accepted
 * ```
 *
 * `accepted` has **no input**. It is computed for display as the three change and
 * computed again server-side on save — the two agree because they use the same
 * arithmetic, and the client's copy exists only so the storekeeper sees the
 * figure they are actually deciding. Sending it would let the four disagree.
 *
 * A **deduction is not a rejection**: recovered paper arrives wet as a matter of
 * course and the supplier is paid the dry weight, while a rejection is a
 * complaint about the load. The reason input appears only when something is
 * rejected, because the server requires it only then.
 *
 * ## The weighbridge is cross-checked, and the page shows the gap
 *
 * `netWeight` is `gross − tare`, derived and displayed live. The lines' received
 * total is an INDEPENDENT measurement of the same truck, so the page shows the
 * difference and warns at the same 10 kg the server refuses at — mirrored from
 * `WEIGHT_TOLERANCE_KG` rather than guessed. A stricter threshold would warn
 * about saves that succeed; a looser one would stay silent about saves that fail,
 * and the second is what makes people stop trusting the screen.
 *
 * The weighbridge is **optional**: a delivery of chemicals in drums is counted,
 * not weighed, and the cross-check is skipped when no gross weight was taken.
 *
 * ## A posted receipt is a RECORD
 *
 * It has moved stock. The server refuses the PATCH, so the form is replaced by a
 * definition list and a plain table, and the way back is *Reverse*.
 */
@Component({
  selector: 'app-goods-receipt-details-page',
  templateUrl: './goods-receipt-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LiveDocumentBanner,
    DatePipe,
    RouterLink,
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
      provide: RECEIPT_HOLDER,
      useFactory: (): ReceiptHolder => ({ array: null, row: null }),
    },
    provideFormStore<GoodsReceiptRow, GoodsReceiptRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          partnerId: fb.control<ObjectId | null>(null, Validators.required),
          purchaseOrderId: fb.control<ObjectId | null>(null),
          receiptDate: fb.control('', Validators.required),
          /*
           * The gate ticket, attachable HERE and not only at creation.
           *
           * A receipt is often opened before its truck has been weighed out —
           * or before anybody has closed the ticket — so the create modal's
           * picker had nothing to offer and hid itself. Without this the
           * weighing could never be attached at all, and the six fields below
           * were back to being typed.
           */
          weighingTicketId: fb.control<ObjectId | null>(null),
          vehicleNo: fb.control(''),
          driverName: fb.control(''),
          grossWeight: fb.control<number | null>(null),
          tareWeight: fb.control<number | null>(null),
          weighInAt: fb.control(''),
          weighOutAt: fb.control(''),
          reference: fb.control(''),
          notes: fb.control(''),
          lines: fb.array([lineGroup(fb)]),
        });

        inject(RECEIPT_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      load: () => {
        const fb = inject(NonNullableFormBuilder);
        const holder = inject(RECEIPT_HOLDER);
        const api = inject(GoodsReceiptsApi);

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
        purchaseOrderId: row.purchaseOrderId ?? null,
        receiptDate: String(row.receiptDate).slice(0, 10),
        weighingTicketId: row.weighingTicketId ? String(row.weighingTicketId) : null,
        vehicleNo: row.vehicleNo ?? '',
        driverName: row.driverName ?? '',
        grossWeight: row.grossWeight ?? null,
        tareWeight: row.tareWeight ?? null,
        weighInAt: row.weighInAt ? String(row.weighInAt).slice(0, 10) : '',
        weighOutAt: row.weighOutAt ? String(row.weighOutAt).slice(0, 10) : '',
        reference: row.reference ?? '',
        notes: row.notes ?? '',
        lines: (row.lines ?? []).map((line) => ({
          itemId: line.itemId,
          receivedQuantity: line.receivedQuantity,
          deductionQuantity: line.deductionQuantity ?? null,
          rejectedQuantity: line.rejectedQuantity ?? null,
          rejectionReason: line.rejectionReason ?? '',
          moisture: line.moisture ?? null,
          unitPrice: line.unitPrice ?? null,
          warehouseId: line.warehouseId,
          supplierLotNo: line.supplierLotNo ?? '',
          notes: line.notes ?? '',
        })),
      }),
      submit: (value) => {
        const v = value as Record<string, any>;
        const holder = inject(RECEIPT_HOLDER);

        const body: GoodsReceiptPayload = {
          partnerId: v['partnerId'],
          purchaseOrderId: v['purchaseOrderId'] || undefined,
          receiptDate: v['receiptDate'],
          /*
           * Attaches; it cannot DETACH, and that is a property of the payload
           * rather than a decision made here.
           *
           * `StripNullsPipe` deletes null keys from every request before Zod
           * sees them, so a cleared picker reaches the server as an absent key
           * — which means "leave it alone". Its own note says clearing needs an
           * explicit endpoint, and `purchaseOrderId` on this same form has the
           * same limit for the same reason.
           *
           * Sending `null` here would LOOK like it detached and would not, so
           * it sends undefined and is honest about doing nothing.
           */
          weighingTicketId: (v['weighingTicketId'] as ObjectId) || undefined,
          vehicleNo: String(v['vehicleNo'] ?? '').trim() || undefined,
          driverName: String(v['driverName'] ?? '').trim() || undefined,
          grossWeight: num(v['grossWeight']),
          tareWeight: num(v['tareWeight']),
          weighInAt: v['weighInAt'] || undefined,
          weighOutAt: v['weighOutAt'] || undefined,
          reference: String(v['reference'] ?? '').trim() || undefined,
          notes: String(v['notes'] ?? '').trim() || undefined,
          lines: (v['lines'] ?? [])
            .filter((line: any) => line.itemId && line.warehouseId)
            .map((line: any) => ({
              itemId: line.itemId,
              receivedQuantity: num(line.receivedQuantity) ?? 0,
              // Omitted rather than sent as 0: the schema has no `.default(0)`
              // precisely so a PATCH cannot silently clear an agreed deduction.
              ...(num(line.deductionQuantity) !== undefined
                ? { deductionQuantity: num(line.deductionQuantity) }
                : {}),
              ...(num(line.rejectedQuantity) !== undefined
                ? { rejectedQuantity: num(line.rejectedQuantity) }
                : {}),
              ...(String(line.rejectionReason ?? '').trim()
                ? { rejectionReason: String(line.rejectionReason).trim() }
                : {}),
              ...(num(line.moisture) !== undefined ? { moisture: num(line.moisture) } : {}),
              ...(num(line.unitPrice) !== undefined ? { unitPrice: num(line.unitPrice) } : {}),
              warehouseId: line.warehouseId,
              ...(String(line.supplierLotNo ?? '').trim()
                ? { supplierLotNo: String(line.supplierLotNo).trim() }
                : {}),
              ...(String(line.notes ?? '').trim()
                ? { notes: String(line.notes).trim() }
                : {}),
            })),
        };

        return inject(GoodsReceiptsApi).update(holder.row!._id, body);
      },
      successToastKey: 'factory.goodsReceipts.saved',
      embedded: true,
    }),
  ],
})
export class GoodsReceiptDetailsPage {
  protected readonly PERM = PERM;
  protected readonly quantity = formatQuantity;
  protected readonly tone = receiptTone;
  protected readonly tolerance = WEIGHT_TOLERANCE_KG;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    GoodsReceiptRow,
    GoodsReceiptRow
  >;
  protected readonly form = this.store.form;

  private readonly holder = inject(RECEIPT_HOLDER);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(GoodsReceiptsApi);
  private readonly weighing = inject(WeighingTicketsApi);
  private readonly items = inject(ItemsApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly printing = inject(PrintingService);

  protected readonly row = signal<GoodsReceiptRow | null>(null);
  protected readonly busy = signal(false);
  protected readonly labels = signal<Record<string, string>>({});

  // ── the gate ticket ───────────────────────────────────────────────────────

  /**
   * Closed weighings no document has claimed yet.
   *
   * Fetched here rather than through `<sa-select api="…">`, and the reason is
   * the SHAPE rather than the scope: `/linkable` answers with whole tickets, so
   * the option can show the plate, the net and the time. Two trucks from one
   * supplier on one morning are otherwise indistinguishable in a dropdown, and
   * picking the wrong one puts another load's weight on this receipt.
   */
  protected readonly tickets = signal<WeighingTicketRow[]>([]);

  /** Whether a weighing is attached — it decides which fields are TYPED. */
  protected readonly ticketId = computed<string | null>(
    () => (this.formValue()['weighingTicketId'] as string) || null,
  );

  /** Plate, net and time, so two trucks are told apart. */
  protected ticketLabel(ticket: WeighingTicketRow): string {
    const at = ticket.secondWeight?.at
      ? new Date(ticket.secondWeight.at).toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';
    return `${ticket.vehiclePlate} — ${ticket.netWeight ?? '—'} ${
      ticket.weightUnit ?? 'KG'
    }${at ? ' · ' + at : ''}`;
  }

  /**
   * The ones on offer, PLUS the one already attached.
   *
   * `/linkable` excludes a ticket a document has claimed — including this
   * receipt's own once it is posted — so without carrying the current one the
   * picker would render a value no option can name, and the trigger would go
   * blank on a receipt that is correctly linked.
   */
  private loadTickets(): void {
    this.weighing
      .linkable('inbound')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          const current = this.row()?.weighingTicketId;
          const list = rows ?? [];

          if (current && !list.some((r) => String(r._id) === String(current))) {
            const mine = this.row();
            list.unshift({
              _id: current,
              vehiclePlate: mine?.vehicleNo ?? String(current),
              netWeight: mine?.netWeight,
              weightUnit: 'KG',
            } as WeighingTicketRow);
          }

          this.tickets.set(list);
        },
        // An empty picker is the honest result: the receipt still saves, with
        // its weights typed, which is what an unweighed delivery does anyway.
        error: () => this.tickets.set([]),
      });
  }

  /**
   * The form's value, mirrored.
   *
   * A `FormArray` is not a signal, so everything derived from the lines reads
   * this — a `computed` over `lines.controls` is evaluated once and never again.
   */
  private readonly formValue = signal<Record<string, any>>({});

  protected readonly loading = computed(() => this.store.status() === 'loading');

  /** A posted or reversed receipt is a record; the server refuses the PATCH. */
  protected readonly readOnly = computed(() => {
    const row = this.row();
    return !row || !receiptIsEditable(row);
  });

  protected readonly canPost = computed(() => {
    const row = this.row();
    return !!row && receiptIsEditable(row);
  });

  protected readonly canReverse = computed(() => {
    const row = this.row();
    return !!row && canReverseReceipt(row);
  });

  protected readonly documentLines = computed(() => this.row()?.lines ?? []);
  protected readonly lineCount = computed(() => this.documentLines().length);

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }

  /** The line values as plain objects — what every figure below is read from. */
  private readonly lineValues = computed(
    () => (this.formValue()['lines'] ?? []) as Record<string, unknown>[],
  );

  /** `gross − tare`, live. Zero when no gross weight was taken. */
  protected readonly netWeight = computed(() =>
    netWeightOf({
      grossWeight: num(this.formValue()['grossWeight']),
      tareWeight: num(this.formValue()['tareWeight']),
    }),
  );

  /** The lines' received total — the second, independent measurement. */
  protected readonly linesTotal = computed(() => {
    const sum = this.lineValues().reduce(
      (running, line) => running + (num(line['receivedQuantity']) ?? 0),
      0,
    );
    return Math.round(sum * 1000) / 1000;
  });

  /**
   * How far the lines disagree with the scale.
   *
   * Zero when the weighbridge was not used, so the warning never fires on a
   * counted delivery.
   */
  protected readonly weightGap = computed(() => {
    const net = this.netWeight();
    if (!net) return 0;
    return Math.round((this.linesTotal() - net) * 1000) / 1000;
  });

  /** Warns at exactly the threshold the server refuses at. */
  protected readonly weightMismatch = computed(
    () => Math.abs(this.weightGap()) > WEIGHT_TOLERANCE_KG,
  );

  /** A tare above the gross — almost always the two readings keyed backwards. */
  protected readonly tareAboveGross = computed(() => {
    const gross = num(this.formValue()['grossWeight']) ?? 0;
    const tare = num(this.formValue()['tareWeight']) ?? 0;
    return Boolean(gross) && tare > gross;
  });

  /**
   * The accepted total across the lines — what will enter stock.
   *
   * Summed from `lineVms` rather than recomputing each line: one derivation of
   * "accepted", so the tile and the row can never disagree.
   */
  protected readonly acceptedTotal = computed(() => {
    const sum = this.lineVms().reduce((running, vm) => running + vm.accepted, 0);
    return Math.round(sum * 1000) / 1000;
  });

  /** The value of what will enter stock — accepted × price, not received × price. */
  protected readonly valueTotal = computed(() => {
    const sum = this.lineVms().reduce((running, vm) => running + vm.value, 0);
    return Math.round(sum * 100) / 100;
  });

  /** Nothing accepted at all — the server refuses the post. */
  protected readonly nothingAccepted = computed(() => this.acceptedTotal() <= 0.001);

  /**
   * Keeps this page current while somebody else works on the same document —
   * see `liveDocument`. Unsaved edits are never overwritten; the banner asks.
   */
  protected readonly live = liveDocument({
    type: 'erp_goods_receipts',
    reload: () => this.store.reload(),
    dirty: () => this.form.dirty,
  });

  constructor() {

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.formValue.set(this.form.getRawValue() as Record<string, any>);
        // On EVERY change, not only on load: the rejection appears and
        // disappears as somebody types, and the validator follows it.
        this.syncRejectionReasons();
      });

    effect(() => {
      if (this.store.status() !== 'loaded') return;

      const row = this.holder.row;
      if (!row || row === this.row()) return;

      this.row.set(row);
      this.formValue.set(this.form.getRawValue() as Record<string, any>);
      // A loaded receipt may already reject something, so the validator has to
      // be right before anybody touches the form.
      this.syncRejectionReasons();
      this.resolveLabels(row);
      // After `row` is set: the list carries the attached ticket, and needs it.
      this.loadTickets();
    });
  }

  /** One request per DISTINCT item, for the read-only table. */
  private resolveLabels(row: GoodsReceiptRow): void {
    const ids = [...new Set((row.lines ?? []).map((line) => String(line.itemId)))];
    if (!ids.length) {
      this.labels.set({});
      return;
    }

    forkJoin(ids.map((id) => this.items.get(id)))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => {
          const map: Record<string, string> = {};
          for (const item of items) map[String(item._id)] = item.code ?? '';
          this.labels.set(map);
        },
        error: () => this.labels.set({}),
      });
  }

  protected label(id: ObjectId | null | undefined): string {
    if (!id) return '—';
    return this.labels()[String(id)] || '—';
  }

  // ── the four quantities ───────────────────────────────────────────────────

  /**
   * Everything the line grid renders, derived ONCE per change.
   *
   * This was five methods called from the template — `acceptedAt($index)`,
   * `isOverrunAt`, `hasRejectionAt`, `missingReasonAt`, `lineValueAt` — and a
   * method in a template runs on every change-detection pass, for every row,
   * whatever caused the pass. Five calls across four lines is twenty
   * recalculations for a keystroke in an unrelated field.
   *
   * A `computed` recalculates only when the mirrored form value actually
   * changes, and the template reads one array. Same arithmetic, same file.
   */
  protected readonly lineVms = computed(() =>
    this.lineValues().map((line) => {
      const quantities = {
        receivedQuantity: num(line['receivedQuantity']),
        deductionQuantity: num(line['deductionQuantity']),
        rejectedQuantity: num(line['rejectedQuantity']),
      };

      const rejected = (quantities.rejectedQuantity ?? 0) > 0;
      const accepted = acceptedOf(quantities);
      const price = num(line['unitPrice']) ?? 0;

      return {
        accepted,
        /** Deduction + rejection above what arrived — refused server-side. */
        overrun: isOverrun(quantities),
        /** Something was rejected, so the reason input appears. */
        rejected,
        /** A rejection with no reason — refused server-side. */
        missingReason:
          rejected && !String(line['rejectionReason'] ?? '').trim(),
        value: Math.round(accepted * price * 100) / 100,
      };
    }),
  );

  /**
   * `rejectionReason` is required only while there IS a rejection.
   *
   * ## The bug this fixes
   *
   * The reason input is rendered behind `@if (vm.rejected)`, so clearing the
   * rejected quantity DESTROYS the element — but the control stays in the
   * FormGroup, because `lineGroup` declares it. A validator added when the
   * rejection appeared would therefore outlive the field: an invalid control
   * nobody can see and nobody can fix, and a form that will not submit with
   * nothing on screen to say why.
   *
   * So the validator is attached and REMOVED with the rejection, and the stale
   * reason is cleared with it — a reason left on a line that rejects nothing is
   * a sentence in the record about something that did not happen.
   *
   * ## Why this is not a validator on the group
   *
   * A cross-field validator would mark the GROUP invalid, and the message would
   * have to be rendered somewhere other than the field it is about. Putting it
   * on the control means `sa-control` shows it in the ordinary place.
   */
  private syncRejectionReasons(): void {
    for (const control of this.lines.controls) {
      const group = control as FormGroup;
      const rejected = num(group.get('rejectedQuantity')?.value) ?? 0;
      const reason = group.get('rejectionReason');
      if (!reason) continue;

      const required = reason.hasValidator(Validators.required);

      if (rejected > 0 && !required) {
        reason.addValidators(Validators.required);
        // `emitEvent: false` — this runs INSIDE a valueChanges subscription,
        // and re-emitting would call it again, for ever.
        reason.updateValueAndValidity({ emitEvent: false });
      } else if (rejected <= 0 && required) {
        reason.removeValidators(Validators.required);
        if (reason.value) reason.setValue('', { emitEvent: false });
        reason.updateValueAndValidity({ emitEvent: false });
      }
    }
  }

  protected addLine(): void {
    this.lines.push(lineGroup(this.fb));
  }

  protected removeLine(index: number): void {
    if (this.lines.length <= 1) return;
    this.lines.removeAt(index);
  }

  // ── lifecycle actions ─────────────────────────────────────────────────────

  /**
   * Books the load into stock.
   *
   * Everything is re-validated server-side here, so this is where the
   * interesting refusals surface — an overrun line, a rejection with no reason,
   * a weighbridge gap over the tolerance.
   */
  protected post(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    void this.confirm
      .ask({
        titleKey: 'factory.goodsReceipts.postTitle',
        messageKey: 'factory.goodsReceipts.postMessage',
        color: 'success',
        action: () => this.api.post(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          type: 'success',
          message: this.transloco.translate('factory.goodsReceipts.posted'),
        });
        // Reload: posting stamps the movement, the totals and the order's
        // received quantities, and the whole view switches to the record.
        this.store.reload();
      });
  }

  /** Undoes a posted receipt with an equal and opposite movement. */
  protected reverse(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    void this.confirm
      .ask({
        titleKey: 'factory.goodsReceipts.reverseTitle',
        messageKey: 'factory.goodsReceipts.reverseMessage',
        color: 'warning',
        action: () => this.api.reverse(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'undo',
          type: 'warning',
          message: this.transloco.translate('factory.goodsReceipts.reversed'),
        });
        this.store.reload();
      });
  }

  /** The stock movement this receipt produced. */
  protected openMovement(): void {
    const id = this.row()?.stockMovementId;
    if (!id) return;
    void this.router.navigate(['/inventory/stock-movements', id]);
  }

  /** The order this receipt was booked against. */
  protected openOrder(): void {
    const id = this.row()?.purchaseOrderId;
    if (!id) return;
    void this.router.navigate(['/purchasing/purchase-orders', id]);
  }

  protected remove(): void {
    const row = this.row();
    if (!row) return;

    void this.confirm
      .ask({
        titleKey: 'factory.goodsReceipts.deleteTitle',
        messageKey: 'factory.goodsReceipts.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          type: 'error',
          message: this.transloco.translate('factory.goodsReceipts.deleted'),
        });
        void this.router.navigate(['/purchasing/goods-receipts']);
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
    if (row) this.printing.printGoodsReceipt(row._id);
  }

}
