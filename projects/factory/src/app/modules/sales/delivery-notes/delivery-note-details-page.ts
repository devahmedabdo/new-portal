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
  Kpi,
  Loading,
  Option,
  SaControl,
  Select,
  ToastService,
  TooltipDirective,
  Column,
  Table,
} from '@space/ui';

import { LocalizedPipe } from '@space/core-translate';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { ViewField } from '../../../shared/view-field/view-field';
import { formatQuantity } from '../../manufacturing/data-access/manufacturing.models';
import { DeliveryNotesApi, SalesOrdersApi } from '../data-access/sales.api';
import {
  DeliveryNotePayload,
  DeliveryNoteRow,
  linesTotalOf,
  netWeightOf,
  canPostNote,
  canReverseNote,
  noteIsEditable,
  noteTone,
  SalesOrderRow,
  tareAboveGross,
  WEIGHT_TOLERANCE_KG,
  weighbridgeAgrees,
} from '../data-access/sales.models';
import { PrintingService } from '../../../shared/print/printing.service';
import { MoneyPipe } from '../../../shared/money.pipe';
import { LiveDocumentBanner, liveDocument } from '../../../shared/live-document/live-document';

interface NoteHolder {
  array: FormArray<FormGroup> | null;
  row: DeliveryNoteRow | null;
}

const NOTE_HOLDER = new InjectionToken<NoteHolder>('delivery-note-holder');

function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    itemId: fb.control<ObjectId | null>(null, Validators.required),
    /** Required for a tracked item — the ledger's rule, not the schema's. */
    lotId: fb.control<ObjectId | null>(null),
    quantity: fb.control<number | null>(null, [
      Validators.required,
      Validators.min(0.001),
    ]),
    unitPrice: fb.control<number | null>(null),
    /** Which line of the ORDER this serves. */
    salesOrderLineIndex: fb.control<number | null>(null),
    warehouseId: fb.control<ObjectId | null>(null),
    notes: fb.control(''),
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
 * Load a lorry — and see whether the weighbridge agrees with the reels.
 *
 * ## The two measurements are shown side by side, live
 *
 * `gross − tare` is the lorry. The lines' quantities are the reels. They measure
 * the same load by different means, and the server refuses a gap beyond ten
 * kilogrammes **at posting** — so the panel shows the difference while the note
 * is still a draft, which is when it can be fixed.
 *
 * The tolerance is copied from the server exactly. A stricter figure here would
 * warn about a load that posts cleanly; a looser one would stay quiet about a
 * load that will be refused.
 *
 * **No weight at all is normal** — a pallet of sheets is counted, not weighed —
 * so the panel says nothing rather than warning about the ordinary case.
 *
 * ## A tare above the gross is refused
 *
 * That is not a light lorry, it is two numbers the wrong way round.
 *
 * ## The order is optional, and choosing one fills the lines
 *
 * A collection sale exists: a customer arrives, pays, and takes two reels. Where
 * an order IS named, its outstanding lines seed the note — with
 * `salesOrderLineIndex` set, because one delivery can serve several lines and
 * the item alone cannot say which.
 *
 * ## A posted note opens read-only
 *
 * The stock has left. The way back is Reverse, from the list — and even that is
 * refused while a return stands against it.
 */
@Component({
  selector: 'app-delivery-note-details-page',
  templateUrl: './delivery-note-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LiveDocumentBanner,
    DatePipe,
    ReactiveFormsModule,
    TranslocoDirective,
    HasPermDirective,
    Card,
    Kpi,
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
      provide: NOTE_HOLDER,
      useFactory: (): NoteHolder => ({ array: null, row: null }),
    },
    provideFormStore<DeliveryNoteRow, DeliveryNoteRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);

        const group = fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          partnerId: fb.control<ObjectId | null>(null, Validators.required),
          salesOrderId: fb.control<ObjectId | null>(null),
          deliveryDate: fb.control(today(), Validators.required),
          warehouseId: fb.control<ObjectId | null>(null),
          vehicleNo: fb.control(''),
          driverName: fb.control(''),
          carrier: fb.control(''),
          grossWeight: fb.control<number | null>(null),
          tareWeight: fb.control<number | null>(null),
          deliveryAddress: fb.control(''),
          receivedByName: fb.control(''),
          notes: fb.control(''),
          lines: fb.array([] as FormGroup[]),
        });

        inject(NOTE_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      /* `paramMap`, not `snapshot` — the router reuses the component. */
      load: () => {
        const fb = inject(NonNullableFormBuilder);
        const holder = inject(NOTE_HOLDER);
        const api = inject(DeliveryNotesApi);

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
              salesOrderId: row.salesOrderId ?? null,
              deliveryDate: row.deliveryDate ? row.deliveryDate.slice(0, 10) : today(),
              warehouseId: row.warehouseId ?? null,
              vehicleNo: row.vehicleNo ?? '',
              driverName: row.driverName ?? '',
              carrier: row.carrier ?? '',
              grossWeight: row.grossWeight ?? null,
              tareWeight: row.tareWeight ?? null,
              deliveryAddress: row.deliveryAddress ?? '',
              receivedByName: row.receivedByName ?? '',
              notes: row.notes ?? '',
              lines: (row.lines ?? []).map((line) => ({
                itemId: line.itemId,
                lotId: line.lotId ?? null,
                quantity: line.quantity,
                unitPrice: line.unitPrice ?? null,
                salesOrderLineIndex: line.salesOrderLineIndex ?? null,
                warehouseId: line.warehouseId ?? null,
                notes: line.notes ?? '',
              })),
            }),
      submit: (value) => {
        const v = value as any;
        const api = inject(DeliveryNotesApi);

        const body: DeliveryNotePayload = {
          partnerId: v.partnerId,
          salesOrderId: v.salesOrderId || undefined,
          deliveryDate: String(v.deliveryDate ?? '').trim() || undefined,
          warehouseId: v.warehouseId || undefined,
          vehicleNo: String(v.vehicleNo ?? '').trim() || undefined,
          driverName: String(v.driverName ?? '').trim() || undefined,
          carrier: String(v.carrier ?? '').trim() || undefined,
          // The NET is never sent: the two weighings are the facts, and a net
          // beside them is a third figure free to contradict both.
          grossWeight: num(v.grossWeight),
          tareWeight: num(v.tareWeight),
          deliveryAddress: String(v.deliveryAddress ?? '').trim() || undefined,
          receivedByName: String(v.receivedByName ?? '').trim() || undefined,
          notes: String(v.notes ?? '').trim() || undefined,
          lines: (v.lines ?? [])
            .filter((line: any) => line.itemId && num(line.quantity) !== null)
            .map((line: any) => ({
              itemId: line.itemId,
              lotId: line.lotId || undefined,
              quantity: num(line.quantity)!,
              unitPrice: num(line.unitPrice),
              salesOrderLineIndex:
                num(line.salesOrderLineIndex) === null
                  ? undefined
                  : Math.trunc(num(line.salesOrderLineIndex)!),
              warehouseId: line.warehouseId || undefined,
              notes: String(line.notes ?? '').trim() || undefined,
            })),
        };

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.deliveryNotes.saved',
      embedded: true,
    }),
  ],
})
export class DeliveryNoteDetailsPage {
  protected readonly PERM = PERM;
  protected readonly quantity = formatQuantity;
  protected readonly tone = noteTone;
  protected readonly tolerance = WEIGHT_TOLERANCE_KG;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    DeliveryNoteRow,
    DeliveryNoteRow
  >;
  protected readonly form = this.store.form;

  private readonly holder = inject(NOTE_HOLDER);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly ordersApi = inject(SalesOrdersApi);
  private readonly docApi = inject(DeliveryNotesApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly printing = inject(PrintingService);

  protected readonly row = signal<DeliveryNoteRow | null>(null);
  protected readonly busy = signal(false);
  protected readonly loading = computed(() => this.store.status() === 'loading');

  protected readonly canPost = computed(() => {
    const row = this.row();
    return !!row && canPostNote(row);
  });

  protected readonly canReverse = computed(() => {
    const row = this.row();
    return !!row && canReverseNote(row);
  });
  /** The order the note ships against, where one is named. */
  protected readonly order = signal<SalesOrderRow | null>(null);

  private readonly formTick = signal(0);

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }

  protected readonly readOnly = computed(() => {
    const row = this.row();
    return Boolean(row) && !noteIsEditable(row!);
  });

  /** `gross − tare`. Derived here as on the server; never a field. */
  protected readonly netWeight = computed(() => {
    this.formTick();
    return netWeightOf(
      this.form.get('grossWeight')?.value,
      this.form.get('tareWeight')?.value,
    );
  });

  /** What the reels say. The independent measurement of the same load. */
  protected readonly linesTotal = computed(() => {
    this.formTick();
    return linesTotalOf(
      this.lines.controls.map((line) => ({
        quantity: Number(line.get('quantity')?.value) || 0,
      })),
    );
  });

  /** `null` where no weight was taken — the server skips the check there. */
  protected readonly agrees = computed(() =>
    weighbridgeAgrees(this.netWeight(), this.linesTotal()),
  );

  protected readonly weightGap = computed(() =>
    Math.round((this.linesTotal() - this.netWeight()) * 1000) / 1000,
  );

  /** Two numbers the wrong way round, refused by the server. */
  protected readonly tareTooHigh = computed(() => {
    this.formTick();
    return tareAboveGross(
      this.form.get('grossWeight')?.value,
      this.form.get('tareWeight')?.value,
    );
  });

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
    type: 'erp_delivery_notes',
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
        if (!noteIsEditable(row)) this.form.disable({ emitEvent: false });
        if (row.salesOrderId) this.loadOrder(String(row.salesOrderId));
      }
    });
  }

  /** Reads the order so its outstanding lines can seed the note. */
  protected loadOrder(orderId: string | null): void {
    if (!orderId) {
      this.order.set(null);
      return;
    }

    this.ordersApi
      .get(orderId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((order) => {
        this.order.set(order);
        // The note follows the order's customer: the server refuses a mismatch.
        if (!this.form.get('partnerId')?.value) {
          this.form.patchValue({ partnerId: order.partnerId } as any);
        }
      });
  }

  /**
   * Seeds the lines from what the order still owes.
   *
   * Each row carries `salesOrderLineIndex`, because one delivery can serve
   * several lines of one order and the item alone cannot say which — without it
   * the server apportions by item, which is right only when it happens to be.
   */
  protected fillFromOrder(): void {
    const order = this.order();
    if (!order || this.readOnly()) return;

    const owed = (order.lines ?? [])
      .map((line, index) => ({ line, index }))
      .filter(
        ({ line }) =>
          (Number(line.quantity) || 0) - (Number(line.deliveredQuantity) || 0) >
          0,
      );

    if (!owed.length) return;

    while (this.lines.length < owed.length) this.lines.push(lineGroup(this.fb));
    while (this.lines.length > owed.length) {
      this.lines.removeAt(this.lines.length - 1);
    }

    owed.forEach(({ line, index }, position) => {
      this.lines.at(position).patchValue({
        itemId: line.itemId,
        quantity:
          Math.round(
            ((Number(line.quantity) || 0) -
              (Number(line.deliveredQuantity) || 0)) *
              1000,
          ) / 1000,
        unitPrice: line.unitPrice,
        salesOrderLineIndex: index,
      });
    });
  }

  protected addLine(): void {
    if (!this.readOnly()) this.lines.push(lineGroup(this.fb));
  }

  protected removeLine(index: number): void {
    if (!this.readOnly() && this.lines.length > 1) this.lines.removeAt(index);
  }
  // ── lifecycle actions ─────────────────────────────────────────────────────

  /** Despatches the load: the stock leaves the warehouse. */
  protected postDoc(): void {
    this.act(
      {
        titleKey: 'factory.deliveryNotes.postTitle',
        messageKey: 'factory.deliveryNotes.postMessage',
        color: 'success',
      },
      (id) => this.docApi.post(id),
      'factory.deliveryNotes.posted',
      'check-mark',
      'success',
    );
  }

  /** Undoes a posted despatch with equal and opposite movements. */
  protected reverseDoc(): void {
    this.act(
      {
        titleKey: 'factory.deliveryNotes.reverseTitle',
        messageKey: 'factory.deliveryNotes.reverseMessage',
        color: 'warning',
      },
      (id) => this.docApi.reverse(id),
      'factory.deliveryNotes.reversed',
      'undo',
      'warning',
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
        titleKey: 'factory.deliveryNotes.deleteTitle',
        messageKey: 'factory.deliveryNotes.deleteMessage',
        color: 'error',
        action: () => this.docApi.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          type: 'error',
          message: this.transloco.translate('factory.deliveryNotes.deleted'),
        });
        void this.router.navigate(['/sales/delivery-notes']);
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
    if (row) this.printing.printDeliveryNote(row._id);
  }

}
