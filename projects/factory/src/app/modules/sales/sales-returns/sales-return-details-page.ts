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
  Column,
  Kpi,
  Loading,
  Option,
  SaControl,
  Select,
  Table,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import { MoneyPipe } from '../../../shared/money.pipe';
import { ViewField } from '../../../shared/view-field/view-field';
import { LocalizedPipe } from '@space/core-translate';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { formatQuantity } from '../../manufacturing/data-access/manufacturing.models';
import { DeliveryNotesApi, SalesReturnsApi } from '../data-access/sales.api';
import {
  DeliveryNoteRow,
  dispositionTone,
  linesTotalOf,
  ReturnDisposition,
  canPostReturn,
  canReverseReturn,
  returnIsEditable,
  returnTone,
  SalesReturnEnums,
  SalesReturnPayload,
  SalesReturnRow,
} from '../data-access/sales.models';
import { LiveDocumentBanner, liveDocument } from '../../../shared/live-document/live-document';

interface ReturnHolder {
  array: FormArray<FormGroup> | null;
  row: SalesReturnRow | null;
}

const RETURN_HOLDER = new InjectionToken<ReturnHolder>('sales-return-holder');

function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    itemId: fb.control<ObjectId | null>(null, Validators.required),
    /** The reel that shipped, where identifiable. A new lot is made otherwise. */
    lotId: fb.control<ObjectId | null>(null),
    quantity: fb.control<number | null>(null, [
      Validators.required,
      Validators.min(0.001),
    ]),
    unitPrice: fb.control<number | null>(null),
    /** Which line of the DELIVERY NOTE — not of the order. */
    deliveryNoteLineIndex: fb.control<number | null>(null),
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
 * Record paper coming back — and why.
 *
 * ## The reason is required, and it is the point of the record
 *
 * Nobody returns paper for no reason, and a return with no reason is a stock
 * adjustment wearing a customer's name.
 *
 * ## The allowance per line is shown, because the server enforces it
 *
 * Nothing may come back that did not go out, and the check is **cumulative**:
 * two returns of eight off a delivery of twelve cannot both post. Showing what
 * is left of each line saves the round trip that would otherwise teach it.
 *
 * ## `scrap` is the destructive choice, and the form says so
 *
 * It posts two movements — the paper in, then written off — so the stock on hand
 * is unchanged and the waste account carries the loss. `restock` and `repulp`
 * put the material back to work. The choice is not implied by the complaint,
 * which is why it is a field.
 *
 * ## `deliveryNoteLineIndex` indexes the NOTE
 *
 * Not the order. The server translates it through the note to find the order
 * line, so sending the order's index would attribute the return to the wrong
 * product.
 */
@Component({
  selector: 'app-sales-return-details-page',
  templateUrl: './sales-return-details-page.html',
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
    TooltipDirective,
    Table,
    Column,
    ViewField,
    MoneyPipe,
    LocalizedPipe,
  ],
  providers: [
    {
      provide: RETURN_HOLDER,
      useFactory: (): ReturnHolder => ({ array: null, row: null }),
    },
    provideFormStore<SalesReturnRow, SalesReturnRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);

        const group = fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          partnerId: fb.control<ObjectId | null>(null, Validators.required),
          deliveryNoteId: fb.control<ObjectId | null>(null),
          returnDate: fb.control(today(), Validators.required),
          // Required — see the class note.
          reason: fb.control('', Validators.required),
          disposition: fb.control<ReturnDisposition>('restock', Validators.required),
          warehouseId: fb.control<ObjectId | null>(null),
          vehicleNo: fb.control(''),
          driverName: fb.control(''),
          notes: fb.control(''),
          lines: fb.array([] as FormGroup[]),
        });

        inject(RETURN_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      /* `paramMap`, not `snapshot` — the router reuses the component. */
      load: () => {
        const fb = inject(NonNullableFormBuilder);
        const holder = inject(RETURN_HOLDER);
        const api = inject(SalesReturnsApi);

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
              deliveryNoteId: row.deliveryNoteId ?? null,
              returnDate: row.returnDate ? row.returnDate.slice(0, 10) : today(),
              reason: row.reason,
              disposition: row.disposition,
              warehouseId: row.warehouseId ?? null,
              vehicleNo: row.vehicleNo ?? '',
              driverName: row.driverName ?? '',
              notes: row.notes ?? '',
              lines: (row.lines ?? []).map((line) => ({
                itemId: line.itemId,
                lotId: line.lotId ?? null,
                quantity: line.quantity,
                unitPrice: line.unitPrice ?? null,
                deliveryNoteLineIndex: line.deliveryNoteLineIndex ?? null,
                warehouseId: line.warehouseId ?? null,
                notes: line.notes ?? '',
              })),
            }),
      submit: (value) => {
        const v = value as any;
        const api = inject(SalesReturnsApi);

        const body: SalesReturnPayload = {
          partnerId: v.partnerId,
          deliveryNoteId: v.deliveryNoteId || undefined,
          returnDate: String(v.returnDate ?? '').trim() || undefined,
          reason: String(v.reason ?? '').trim(),
          disposition: v.disposition,
          warehouseId: v.warehouseId || undefined,
          vehicleNo: String(v.vehicleNo ?? '').trim() || undefined,
          driverName: String(v.driverName ?? '').trim() || undefined,
          notes: String(v.notes ?? '').trim() || undefined,
          lines: (v.lines ?? [])
            .filter((line: any) => line.itemId && num(line.quantity) !== null)
            .map((line: any) => ({
              itemId: line.itemId,
              lotId: line.lotId || undefined,
              quantity: num(line.quantity)!,
              unitPrice: num(line.unitPrice),
              deliveryNoteLineIndex:
                num(line.deliveryNoteLineIndex) === null
                  ? undefined
                  : Math.trunc(num(line.deliveryNoteLineIndex)!),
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
      successToastKey: 'factory.salesReturns.saved',
      embedded: true,
    }),
  ],
})
export class SalesReturnDetailsPage {
  protected readonly PERM = PERM;
  protected readonly quantity = formatQuantity;
  protected readonly tone = returnTone;
  protected readonly dispositionTone = dispositionTone;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    SalesReturnRow,
    SalesReturnRow
  >;
  protected readonly form = this.store.form;

  private readonly holder = inject(RETURN_HOLDER);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(SalesReturnsApi);
  private readonly notesApi = inject(DeliveryNotesApi);
  private readonly docApi = inject(SalesReturnsApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly row = signal<SalesReturnRow | null>(null);
  protected readonly busy = signal(false);
  protected readonly loading = computed(() => this.store.status() === 'loading');

  protected readonly canPost = computed(() => {
    const row = this.row();
    return !!row && canPostReturn(row);
  });

  protected readonly canReverse = computed(() => {
    const row = this.row();
    return !!row && canReverseReturn(row);
  });
  protected readonly enums = signal<SalesReturnEnums>({
    statuses: [],
    dispositions: [],
  });

  /** The shipment this comes back off, where one is named. */
  protected readonly note = signal<DeliveryNoteRow | null>(null);
  /** What earlier POSTED returns already took back, per note line. */
  protected readonly alreadyBack = signal<Map<number, number>>(new Map());

  private readonly formTick = signal(0);

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }

  protected readonly readOnly = computed(() => {
    const row = this.row();
    return Boolean(row) && !returnIsEditable(row!);
  });

  /** The destructive choice — it writes the stock in and then off. */
  protected readonly isScrap = computed(() => {
    this.formTick();
    return this.form.get('disposition')?.value === 'scrap';
  });

  protected readonly total = computed(() => {
    this.formTick();
    return linesTotalOf(
      this.lines.controls.map((line) => ({
        quantity: Number(line.get('quantity')?.value) || 0,
      })),
    );
  });

  /**
   * Keeps this page current while somebody else works on the same document —
   * see `liveDocument`. Unsaved edits are never overwritten; the banner asks.
   */
  protected readonly live = liveDocument({
    type: 'erp_sales_returns',
    reload: () => this.store.reload(),
    dirty: () => this.form.dirty,
  });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.formTick.update((n) => n + 1));

    effect(() => {
      if (this.store.status() !== 'loaded') return;
      const row = this.holder.row;
      if (row && this.row() !== row) {
        this.row.set(row);
        if (!returnIsEditable(row)) this.form.disable({ emitEvent: false });
        if (row.deliveryNoteId) this.loadNote(String(row.deliveryNoteId));
      }
    });
  }

  /**
   * Reads the shipment, and what has already come back off it.
   *
   * Both are needed for the allowance: the server's check is cumulative, so two
   * returns of eight off a delivery of twelve cannot both post — and a form that
   * shows the ceiling saves the round trip that would otherwise teach it.
   */
  protected loadNote(noteId: string | null): void {
    if (!noteId) {
      this.note.set(null);
      this.alreadyBack.set(new Map());
      return;
    }

    this.notesApi
      .get(noteId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((note) => {
        this.note.set(note);
        if (!this.form.get('partnerId')?.value) {
          this.form.patchValue({ partnerId: note.partnerId } as any);
        }
      });

    this.api
      .forDeliveryNote(noteId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => {
        const taken = new Map<number, number>();
        for (const row of rows) {
          // POSTED only: a draft has moved nothing, and a reversed one was keyed
          // by mistake. Counting either would understate the allowance.
          if (row.returnStatus !== 'posted') continue;
          if (this.row() && String(row._id) === String(this.row()!._id)) {
            continue;
          }
          for (const line of row.lines ?? []) {
            const index = Number(line.deliveryNoteLineIndex);
            if (!Number.isInteger(index)) continue;
            taken.set(
              index,
              (taken.get(index) ?? 0) + (Number(line.quantity) || 0),
            );
          }
        }
        this.alreadyBack.set(taken);
      });
  }

  /** What is left of the note's line this row points at. `null` with no note. */
  protected allowance(index: number): number | null {
    this.formTick();
    const note = this.note();
    if (!note) return null;

    const noteIndex = Number(
      this.lines.at(index)?.get('deliveryNoteLineIndex')?.value,
    );
    if (!Number.isInteger(noteIndex)) return null;

    const noteLine = (note.lines ?? [])[noteIndex];
    if (!noteLine) return null;

    const shipped = Number(noteLine.quantity) || 0;
    const back = this.alreadyBack().get(noteIndex) ?? 0;
    return Math.round((shipped - back) * 1000) / 1000;
  }

  /** The server refuses this. Saying so here saves the round trip. */
  protected exceedsAllowance(index: number): boolean {
    const allowance = this.allowance(index);
    if (allowance === null) return false;
    const wanted = Number(this.lines.at(index)?.get('quantity')?.value) || 0;
    return wanted - allowance > 0.001;
  }

  /**
   * Seeds the lines from the shipment.
   *
   * Each row carries `deliveryNoteLineIndex` — the NOTE's index, which is what
   * the server translates through to find the order line.
   */
  protected fillFromNote(): void {
    const note = this.note();
    if (!note || this.readOnly()) return;

    const rows = (note.lines ?? []).map((line, index) => ({ line, index }));
    if (!rows.length) return;

    while (this.lines.length < rows.length) this.lines.push(lineGroup(this.fb));
    while (this.lines.length > rows.length) {
      this.lines.removeAt(this.lines.length - 1);
    }

    rows.forEach(({ line, index }, position) => {
      this.lines.at(position).patchValue({
        itemId: line.itemId,
        lotId: line.lotId ?? null,
        // Zero, not the shipped quantity: a return is usually partial, and
        // pre-filling the full load invites somebody to post it by accident.
        quantity: null,
        unitPrice: line.unitPrice ?? null,
        deliveryNoteLineIndex: index,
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

  /**
   * Books the return into stock, per its disposition.
   *
   * NOT a reversal of the despatch: the goods came back, and both documents
   * stay in the register.
   */
  protected postDoc(): void {
    this.act(
      {
        titleKey: 'factory.salesReturns.postTitle',
        messageKey: 'factory.salesReturns.postMessage',
        color: 'success',
      },
      (id) => this.docApi.post(id),
      'factory.salesReturns.posted',
      'check-mark',
      'success',
    );
  }

  protected reverseDoc(): void {
    this.act(
      {
        titleKey: 'factory.salesReturns.reverseTitle',
        messageKey: 'factory.salesReturns.reverseMessage',
        color: 'warning',
      },
      (id) => this.docApi.reverse(id),
      'factory.salesReturns.reversed',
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
        titleKey: 'factory.salesReturns.deleteTitle',
        messageKey: 'factory.salesReturns.deleteMessage',
        color: 'error',
        action: () => this.docApi.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          type: 'error',
          message: this.transloco.translate('factory.salesReturns.deleted'),
        });
        void this.router.navigate(['/sales/sales-returns']);
      });
  }
}
