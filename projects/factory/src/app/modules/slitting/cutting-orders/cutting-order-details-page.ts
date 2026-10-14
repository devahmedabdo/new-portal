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
import { ConfirmService } from '@space/ui-modal';
import {
  FormArray,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { switchMap, tap } from 'rxjs';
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
import { ViewField } from '../../../shared/view-field/view-field';
import { LocalizedPipe } from '@space/core-translate';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { formatQuantity } from '../../manufacturing/data-access/manufacturing.models';
import { StockLotsApi } from '../../inventory/data-access/stock.api';
import { CuttingOrdersApi, CuttingPatternsApi } from '../data-access/slitting.api';
import {
  canPostCut,
  canReverseCut,
  cutIsEditable,
  cutTone,
  CuttingOrderPayload,
  CuttingOrderRow,
  fitsWidth,
  outputWeightOf,
  parentWidthOf,
  rollCountOf,
  trimWeightOf,
  trimWidthOf,
  usedWidthOf,
  weightPerRoll,
  yieldPercentOf,
  yieldTone,
} from '../data-access/slitting.models';
import { LiveDocumentBanner, liveDocument } from '../../../shared/live-document/live-document';

interface CutHolder {
  array: FormArray<FormGroup> | null;
  row: CuttingOrderRow | null;
}

const CUT_HOLDER = new InjectionToken<CutHolder>('cutting-order-holder');

function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    itemId: fb.control<ObjectId | null>(null, Validators.required),
    /** Millimetres. */
    width: fb.control<number | null>(null, [
      Validators.required,
      Validators.min(1),
    ]),
    count: fb.control<number | null>(1, [Validators.required, Validators.min(1)]),
    weightPerRoll: fb.control<number | null>(null),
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
 * Plan a cut — and see whether it fits while you type.
 *
 * ## The fit is computed live, from the same rule the server enforces
 *
 * `Σ (width × count) ≤ parentWidth`, tolerance one millimetre. The operator sees
 * the trim approach zero as they key the widths, rather than a 422 after they
 * press save — and this is a screen somebody uses standing at a machine, where a
 * round trip to learn "that does not fit" is a round trip too many.
 *
 * The tolerance is copied deliberately: a stricter rule here would refuse a save
 * that would have succeeded, and a looser one would promise a save that fails.
 *
 * ## The trim is never an input
 *
 * It is `parentWidth − Σ(width × count)`, and its weight is the difference
 * between the reel and the rolls. Nothing stores it and nothing asks for it: the
 * yield is what survived.
 *
 * ## Choosing a pattern FILLS the lines; it does not replace them
 *
 * The pattern is a template — the lines are what will actually be cut, and the
 * operator adjusts them. The pattern carries widths and counts but never the
 * item, because the same pattern cuts testliner one shift and fluting the next.
 *
 * ## A posted cut opens read-only
 *
 * It has issued a reel and created rolls; the server refuses the PATCH. The way
 * back is Reverse, from the list.
 */
@Component({
  selector: 'app-cutting-order-details-page',
  templateUrl: './cutting-order-details-page.html',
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
    LocalizedPipe,
  ],
  providers: [
    {
      provide: CUT_HOLDER,
      useFactory: (): CutHolder => ({ array: null, row: null }),
    },
    provideFormStore<CuttingOrderRow, CuttingOrderRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          code: fb.control(''),
          parentLotId: fb.control<ObjectId | null>(null, Validators.required),
          cuttingPatternId: fb.control<ObjectId | null>(null),
          machineId: fb.control<ObjectId | null>(null),
          cuttingDate: fb.control(today(), Validators.required),
          warehouseId: fb.control<ObjectId | null>(null),
          notes: fb.control(''),
          lines: fb.array([] as FormGroup[]),
        });

        inject(CUT_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      /* `paramMap`, not `snapshot` — the router reuses the component. */
      load: () => {
        const fb = inject(NonNullableFormBuilder);
        const holder = inject(CUT_HOLDER);
        const api = inject(CuttingOrdersApi);

        return inject(ActivatedRoute).paramMap.pipe(
          switchMap((params) => api.get(params.get('id') as ObjectId)),
          tap((row) => {
            holder.row = row;
            const array = holder.array;
            if (!array) return;
            // Grown before the patch — `FormArray.patchValue` drops values past
            // the current length.
            const wanted = row.lines?.length ?? 0;
            while (array.length < wanted) array.push(lineGroup(fb));
            while (array.length > wanted) array.removeAt(array.length - 1);
            if (!array.length && cutIsEditable(row)) array.push(lineGroup(fb));
          }),
        );
      },
      toForm: (row) => ({
        code: row.code,
        parentLotId: row.parentLotId,
        cuttingPatternId: row.cuttingPatternId ?? null,
        machineId: row.machineId ?? null,
        cuttingDate: row.cuttingDate ? String(row.cuttingDate).slice(0, 10) : today(),
        warehouseId: row.warehouseId ?? null,
        notes: row.notes ?? '',
        lines: (row.lines ?? []).map((line) => ({
          itemId: line.itemId,
          width: line.width,
          count: line.count,
          weightPerRoll: line.weightPerRoll ?? null,
          warehouseId: line.warehouseId ?? null,
          notes: line.notes ?? '',
        })),
      }),
      submit: (value) => {
        const v = value as any;
        const holder = inject(CUT_HOLDER);

        const body: CuttingOrderPayload = {
          parentLotId: v.parentLotId,
          cuttingPatternId: v.cuttingPatternId || undefined,
          machineId: v.machineId || undefined,
          cuttingDate: String(v.cuttingDate ?? '').trim() || undefined,
          warehouseId: v.warehouseId || undefined,
          notes: String(v.notes ?? '').trim() || undefined,
          lines: (v.lines ?? [])
            .filter((line: any) => line.itemId && num(line.width) !== null)
            .map((line: any) => ({
              itemId: line.itemId,
              width: num(line.width)!,
              count: Math.max(1, Math.trunc(num(line.count) ?? 1)),
              // Only when weighed: the server derives it from the width
              // otherwise, and a zero here would be a claim rather than a gap.
              weightPerRoll: num(line.weightPerRoll),
              warehouseId: line.warehouseId || undefined,
              notes: String(line.notes ?? '').trim() || undefined,
            })),
        };

        const code = String(v.code ?? '').trim().toUpperCase();
        if (code) body.code = code;

        return inject(CuttingOrdersApi).update(holder.row!._id, body);
      },
      successToastKey: 'factory.cuttingOrders.saved',
      embedded: true,
    }),
  ],
})
export class CuttingOrderDetailsPage {
  protected readonly PERM = PERM;
  protected readonly quantity = formatQuantity;
  protected readonly tone = cutTone;
  protected readonly yieldTone = yieldTone;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    CuttingOrderRow,
    CuttingOrderRow
  >;
  protected readonly form = this.store.form;

  private readonly holder = inject(CUT_HOLDER);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly patternsApi = inject(CuttingPatternsApi);
  private readonly lotsApi = inject(StockLotsApi);
  private readonly api = inject(CuttingOrdersApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly row = signal<CuttingOrderRow | null>(null);
  protected readonly busy = signal(false);
  protected readonly loading = computed(() => this.store.status() === 'loading');

  /** The reel being cut — its width and weight are what everything measures against. */
  protected readonly parentWidth = signal(0);
  protected readonly parentWeight = signal(0);
  protected readonly parentCode = signal('');

  private readonly formTick = signal(0);

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }

  /** A posted cut has moved stock: a record, and the way back is Reverse. */
  protected readonly readOnly = computed(() => {
    const row = this.row();
    return !row || !cutIsEditable(row);
  });

  protected readonly canPost = computed(() => {
    const row = this.row();
    return !!row && canPostCut(row);
  });

  protected readonly canReverse = computed(() => {
    const row = this.row();
    return !!row && canReverseCut(row);
  });

  /** The current lines, as plain numbers, recomputed on every keystroke. */
  private readonly lineValues = computed(() => {
    this.formTick();
    return this.lines.controls.map((line) => ({
      width: Number(line.get('width')?.value) || 0,
      count: Number(line.get('count')?.value) || 0,
      weightPerRoll: line.get('weightPerRoll')?.value ?? null,
    }));
  });

  protected readonly usedWidth = computed(() => usedWidthOf(this.lineValues()));
  protected readonly rollCount = computed(() => rollCountOf(this.lineValues()));

  /** The same comparison the server makes, tolerance included. */
  protected readonly fits = computed(() =>
    fitsWidth(this.usedWidth(), this.parentWidth()),
  );

  /** Negative when it does not fit — and the screen says so rather than clamping. */
  protected readonly trimWidth = computed(() =>
    trimWidthOf(this.usedWidth(), this.parentWidth()),
  );

  protected readonly outputWeight = computed(() =>
    outputWeightOf(this.lineValues(), this.parentWidth(), this.parentWeight()),
  );

  protected readonly trimWeight = computed(() =>
    trimWeightOf(this.outputWeight(), this.parentWeight()),
  );

  protected readonly yieldPercent = computed(() =>
    yieldPercentOf(this.outputWeight(), this.parentWeight()),
  );

  /**
   * Keeps this page current while somebody else works on the same document —
   * see `liveDocument`. Unsaved edits are never overwritten; the banner asks.
   */
  protected readonly live = liveDocument({
    type: 'erp_cutting_orders',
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
        if (!cutIsEditable(row)) this.form.disable({ emitEvent: false });
        else this.form.enable({ emitEvent: false });

        // A posted cut measures against its SNAPSHOT — a later correction to the
        // reel's recorded width must not re-yield a cut already made.
        if (row.parentWidth && row.parentWeight) {
          this.parentWidth.set(Number(row.parentWidth));
          this.parentWeight.set(Number(row.parentWeight));
          this.parentCode.set(row.parentLot?.code ?? '');
        } else {
          this.loadParent(String(row.parentLotId));
        }
      }
    });
  }

  // ── lifecycle actions ─────────────────────────────────────────────────────

  /**
   * Commits the cut: the jumbo leaves stock and the rolls enter it.
   *
   * Everything is re-validated server-side, so this is where a cut that no
   * longer fits — a reel re-weighed, a roll width edited — is refused.
   */
  protected post(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    void this.confirm
      .ask({
        titleKey: 'factory.cuttingOrders.postTitle',
        messageKey: 'factory.cuttingOrders.postMessage',
        color: 'success',
        action: () => this.api.post(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          type: 'success',
          message: this.transloco.translate('factory.cuttingOrders.posted'),
        });
        // Reload: posting creates the roll lots and snapshots the parent's
        // width and weight onto the order.
        this.store.reload();
      });
  }

  /** Undoes a posted cut with equal and opposite movements. */
  protected reverse(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    void this.confirm
      .ask({
        titleKey: 'factory.cuttingOrders.reverseTitle',
        messageKey: 'factory.cuttingOrders.reverseMessage',
        color: 'warning',
        action: () => this.api.reverse(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'undo',
          type: 'warning',
          message: this.transloco.translate('factory.cuttingOrders.reversed'),
        });
        this.store.reload();
      });
  }

  /** The jumbo this order cuts. */
  protected openParent(): void {
    const id = this.row()?.parentLotId;
    if (!id) return;
    void this.router.navigate(['/inventory/stock-lots', id]);
  }

  protected remove(): void {
    const row = this.row();
    if (!row) return;

    void this.confirm
      .ask({
        titleKey: 'factory.cuttingOrders.deleteTitle',
        messageKey: 'factory.cuttingOrders.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          type: 'error',
          message: this.transloco.translate('factory.cuttingOrders.deleted'),
        });
        void this.router.navigate(['/slitting/cutting-orders']);
      });
  }

  /** Reads the reel, so the fit can be computed before anything is saved. */
  protected loadParent(lotId: string | null): void {
    if (!lotId) {
      this.parentWidth.set(0);
      this.parentWeight.set(0);
      this.parentCode.set('');
      return;
    }

    this.lotsApi
      .get(lotId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((lot: any) => {
        this.parentWidth.set(parentWidthOf(lot));
        this.parentWeight.set(Number(lot?.initialQuantity) || 0);
        this.parentCode.set(lot?.code ?? '');
      });
  }

  /**
   * Fills the lines from a pattern — widths and counts only.
   *
   * The item stays the operator's, because the same pattern cuts testliner one
   * shift and fluting the next, and a template that carried the product would
   * need one copy per grade.
   */
  protected applyPattern(patternId: string | null): void {
    if (!patternId || this.readOnly()) return;

    this.patternsApi
      .get(patternId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((pattern) => {
        const wanted = pattern.lines?.length ?? 0;
        // Keep whatever item was already chosen on the first row: an operator
        // picks the product, then the pattern, and losing the product would be
        // the form undoing their work.
        const keepItem = this.lines.at(0)?.get('itemId')?.value ?? null;

        while (this.lines.length < wanted) this.lines.push(lineGroup(this.fb));
        while (this.lines.length > wanted) this.lines.removeAt(this.lines.length - 1);

        (pattern.lines ?? []).forEach((line, index) => {
          this.lines.at(index).patchValue({
            width: line.width,
            count: line.count,
            itemId: this.lines.at(index).get('itemId')?.value ?? keepItem,
          });
        });
      });
  }

  /** A roll's weight, derived or weighed — shown per row as it is typed. */
  protected rollWeight(index: number): number {
    this.formTick();
    const line = this.lineValues()[index];
    if (!line) return 0;
    return weightPerRoll(line, this.parentWidth(), this.parentWeight());
  }

  protected addLine(): void {
    if (!this.readOnly()) this.lines.push(lineGroup(this.fb));
  }

  protected removeLine(index: number): void {
    if (!this.readOnly()) this.lines.removeAt(index);
  }
}
