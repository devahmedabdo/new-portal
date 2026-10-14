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
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ConfirmService, ModalService, provideModal } from '@space/ui-modal';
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
import { switchMap, tap } from 'rxjs';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { ViewField } from '../../../shared/view-field/view-field';
import { ItemsApi } from '../data-access/inventory.api';
import { ItemRow } from '../data-access/inventory.models';
import { StockLotsApi } from '../data-access/stock.api';
import {
  formatQuantity,
  LotMeasurement,
  LotQcStatus,
  qcTone,
  StockLotEnums,
  StockLotRow,
  StockLotUpdatePayload,
} from '../data-access/stock.models';
import { LotLabelsModal } from './lot-labels-modal';
import { MoneyPipe } from '../../../shared/money.pipe';
import { LiveDocumentBanner, liveDocument } from '../../../shared/live-document/live-document';

/** Carries the loaded row out of the `load` factory — the house pattern. */
interface LotHolder {
  row: StockLotRow | null;
}

const LOT_HOLDER = new InjectionToken<LotHolder>('stock-lot-details-holder');

function num(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Drop the empty measurements so an untouched block is omitted, not sent blank.
 *
 * A lot of starch has none of these, and sending ten nulls would store an empty
 * object that reads as "measured, and all zero" — which is a different and much
 * worse statement than "not measured yet".
 */
function cleanMeasured(raw: Record<string, unknown>): LotMeasurement | undefined {
  const grade = String(raw?.['grade'] ?? '').trim();
  const measured: LotMeasurement = {
    grade: grade || undefined,
    gsm: num(raw?.['gsm']),
    width: num(raw?.['width']),
    length: num(raw?.['length']),
    diameter: num(raw?.['diameter']),
    coreDiameter: num(raw?.['coreDiameter']),
    moisture: num(raw?.['moisture']),
    bf: num(raw?.['bf']),
    cmt: num(raw?.['cmt']),
    brightness: num(raw?.['brightness']),
  };
  const filled = Object.entries(measured).filter(([, v]) => v !== undefined);
  return filled.length ? (Object.fromEntries(filled) as LotMeasurement) : undefined;
}

/**
 * One row of the actuals-against-specification table.
 *
 * `spec` names the field on the ITEM's `paperSpec`, which is not always the same
 * name: a lot records `diameter` where the specification calls it
 * `reelDiameter`, and `length` is a property of the parcel that no specification
 * has an opinion about.
 */
interface SpecRow {
  labelKey: string;
  measured: keyof LotMeasurement;
  spec: string | null;
}

const SPEC_ROWS: SpecRow[] = [
  { labelKey: 'factory.stockLots.fields.grade', measured: 'grade', spec: 'grade' },
  { labelKey: 'factory.stockLots.fields.gsm', measured: 'gsm', spec: 'gsm' },
  { labelKey: 'factory.stockLots.fields.width', measured: 'width', spec: 'width' },
  { labelKey: 'factory.stockLots.fields.length', measured: 'length', spec: null },
  { labelKey: 'factory.stockLots.fields.diameter', measured: 'diameter', spec: 'reelDiameter' },
  {
    labelKey: 'factory.stockLots.fields.coreDiameter',
    measured: 'coreDiameter',
    spec: 'coreDiameter',
  },
  { labelKey: 'factory.stockLots.fields.moisture', measured: 'moisture', spec: 'moisture' },
  { labelKey: 'factory.stockLots.fields.bf', measured: 'bf', spec: 'bf' },
  { labelKey: 'factory.stockLots.fields.cmt', measured: 'cmt', spec: 'cmt' },
  {
    labelKey: 'factory.stockLots.fields.brightness',
    measured: 'brightness',
    spec: 'brightness',
  },
];

/** A comparison row, resolved against one lot and its item. */
interface Comparison {
  labelKey: string;
  measured: string | number | null;
  spec: string | number | null;
  /** Only when both sides are numbers. Signed, measured minus specified. */
  delta: number | null;
}

/**
 * One lot, whole (`/inventory/stock-lots/:id`).
 *
 * ## Why this is a page and not the modal it replaced
 *
 * A lot is opened by whoever receives the parcel — this reel, this weight, this
 * hall — and finished by whoever measures it, hours later and with an instrument
 * in their hand. The old modal asked one person for both jobs at once: twenty-five
 * controls, of which the ten that matter most are readings nobody had taken yet.
 *
 * So creating is three fields in a dialog (see {@link StockLotFormModal}) and
 * everything else is here, where there is room for the thing a lot detail screen
 * exists to show.
 *
 * ## The actuals sit beside the specification, because that comparison IS quality control
 *
 * `ErpItem.paperSpec` is what a 500 gsm brown board is *supposed* to be;
 * `measured` is what this reel *is*. A customer tolerance of `500 ± 10` is
 * meaningless without an actual to test against, and a screen that shows only
 * one of the two makes the comparison somebody's memory exercise.
 *
 * The table shows both and the signed difference — **and deliberately passes no
 * judgement on it.** There is no tolerance on the server, so a red row here
 * would be a threshold this screen invented, and an invented threshold either
 * warns about lots that are fine or stays quiet about lots that are not. The
 * numbers are stated; the decision is the `qcStatus` control, made by a person.
 *
 * ## The identity fields are facts, not controls
 *
 * `itemId`, `lotType`, `initialQuantity` and the ancestry are what every
 * movement and every trace point at, so `PATCH` refuses them. They render as
 * text in a definition list. `code` too: the reel number is written on the reel
 * and printed on the label, and renaming it here would orphan both.
 *
 * `warehouseId` is the interesting middle case — accepted only while the lot has
 * no movements. Once it has any, location follows transfers, so the control is
 * disabled with a hint saying which screen owns it now, rather than accepting a
 * change the server will silently drop.
 */
@Component({
  selector: 'app-lot-details-page',
  templateUrl: './lot-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LiveDocumentBanner,
    DatePipe,
    ReactiveFormsModule,
    TranslocoDirective,
    LocalizedPipe,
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
    ...provideModal(),
    { provide: LOT_HOLDER, useFactory: (): LotHolder => ({ row: null }) },
    provideFormStore<StockLotRow, StockLotRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          warehouseId: fb.control<ObjectId | null>(null, Validators.required),
          location: fb.control(''),
          barcode: fb.control(''),
          supplierLotNo: fb.control(''),
          producedAt: fb.control(''),
          expiryDate: fb.control(''),
          qcStatus: fb.control<string | null>(null),
          notes: fb.control(''),
          measured: fb.group({
            grade: fb.control(''),
            gsm: fb.control<number | null>(null),
            width: fb.control<number | null>(null),
            length: fb.control<number | null>(null),
            diameter: fb.control<number | null>(null),
            coreDiameter: fb.control<number | null>(null),
            moisture: fb.control<number | null>(null),
            bf: fb.control<number | null>(null),
            cmt: fb.control<number | null>(null),
            brightness: fb.control<number | null>(null),
          }),
        });
      },
      /*
       * `paramMap`, not `snapshot`: the page navigates to itself — a parent or a
       * child lot from the trace, a scan that lands on another reel — and the
       * router reuses the component, so a snapshot goes on showing the first id
       * while the URL says another.
       */
      load: () => {
        const holder = inject(LOT_HOLDER);
        const api = inject(StockLotsApi);

        return inject(ActivatedRoute).paramMap.pipe(
          switchMap((params) => api.get(params.get('id') as ObjectId)),
          tap((row) => (holder.row = row)),
        );
      },
      toForm: (row) => ({
        warehouseId: row.warehouseId,
        location: row.location ?? '',
        barcode: row.barcode ?? '',
        supplierLotNo: row.supplierLotNo ?? '',
        producedAt: row.producedAt ? String(row.producedAt).slice(0, 10) : '',
        expiryDate: row.expiryDate ? String(row.expiryDate).slice(0, 10) : '',
        qcStatus: row.qcStatus,
        notes: row.notes ?? '',
        measured: {
          grade: row.measured?.grade ?? '',
          gsm: row.measured?.gsm ?? null,
          width: row.measured?.width ?? null,
          length: row.measured?.length ?? null,
          diameter: row.measured?.diameter ?? null,
          coreDiameter: row.measured?.coreDiameter ?? null,
          moisture: row.measured?.moisture ?? null,
          bf: row.measured?.bf ?? null,
          cmt: row.measured?.cmt ?? null,
          brightness: row.measured?.brightness ?? null,
        },
      }),
      submit: (value) => {
        const v = value as Record<string, unknown>;
        const holder = inject(LOT_HOLDER);

        /*
         * The identity fields are absent on purpose — the server strips them,
         * and a form that sent them would report a success that changed
         * nothing. `warehouseId` goes only because a lot with no movements can
         * still be relocated; once it has any, the server ignores it.
         */
        const patch: StockLotUpdatePayload = {
          warehouseId: v['warehouseId'] as ObjectId,
          location: String(v['location'] ?? '').trim(),
          barcode: String(v['barcode'] ?? '').trim(),
          supplierLotNo: String(v['supplierLotNo'] ?? '').trim(),
          producedAt: String(v['producedAt'] ?? '') || undefined,
          expiryDate: String(v['expiryDate'] ?? '') || undefined,
          notes: String(v['notes'] ?? '').trim(),
          qcStatus: (v['qcStatus'] as LotQcStatus) ?? undefined,
          measured: cleanMeasured(v['measured'] as Record<string, unknown>),
        };

        return inject(StockLotsApi).update(holder.row!._id, patch);
      },
      successToastKey: 'factory.stockLots.saved',
      embedded: true,
    }),
  ],
})
export class LotDetailsPage {
  protected readonly PERM = PERM;
  protected readonly quantity = formatQuantity;
  protected readonly qcTone = qcTone;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    StockLotRow,
    StockLotRow
  >;
  protected readonly form = this.store.form;

  private readonly holder = inject(LOT_HOLDER);
  private readonly api = inject(StockLotsApi);
  private readonly items = inject(ItemsApi);
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * The loaded row.
   *
   * `FormStore` exposes the form, not the record behind it, so it is carried out
   * of the `load` factory on the injected holder and published from an effect on
   * `status()`. A `queueMicrotask` would fire before the request returns and
   * read `null` for ever.
   */
  protected readonly row = signal<StockLotRow | null>(null);

  /** The item, for its specification. The row populates only code and name. */
  protected readonly item = signal<ItemRow | null>(null);

  protected readonly enums = signal<StockLotEnums>({ types: [], qcStatuses: [] });

  protected readonly loading = computed(() => this.store.status() === 'loading');

  /**
   * A lot with movements can no longer be relocated by hand: the server ignores
   * `warehouseId` in that case, so the control says so rather than accepting a
   * change that goes nowhere.
   */
  protected readonly locationIsFixed = computed(() => !!this.row()?.sourceMovementId);

  /** A lot with any movement is history; deleting it breaks every trace through it. */
  protected readonly canDelete = computed(() => {
    const row = this.row();
    return !!row && !row.sourceMovementId && row.remainingQuantity === 0;
  });

  /** How full the lot still is. Clamped: an over-issued lot would run past its track. */
  protected readonly fillPercent = computed(() => {
    const row = this.row();
    if (!row?.initialQuantity) return 0;
    const ratio = (row.remainingQuantity * 100) / row.initialQuantity;
    return Math.max(0, Math.min(100, Math.round(ratio)));
  });

  /**
   * The actuals beside the specification.
   *
   * Rows where NEITHER side has a value are dropped: a lot of starch would
   * otherwise render ten dashes, which says nothing and buries the two lines
   * that do.
   */
  protected readonly comparison = computed<Comparison[]>(() => {
    const measured = (this.row()?.measured ?? {}) as Record<string, unknown>;
    const spec = (this.item()?.paperSpec ?? {}) as Record<string, unknown>;

    return SPEC_ROWS.map((definition) => {
      const actual = (measured[definition.measured] ?? null) as string | number | null;
      const wanted = definition.spec
        ? ((spec[definition.spec] ?? null) as string | number | null)
        : null;

      return {
        labelKey: definition.labelKey,
        measured: actual === '' ? null : actual,
        spec: wanted === '' ? null : wanted,
        delta:
          typeof actual === 'number' && typeof wanted === 'number'
            ? Math.round((actual - wanted) * 1000) / 1000
            : null,
      };
    }).filter((entry) => entry.measured !== null || entry.spec !== null);
  });

  /** Whether anything at all has been measured — drives the empty state. */
  protected readonly hasComparison = computed(() => this.comparison().length > 0);

  /** How many lots were consumed to make this one. Counted here so the template
   * needs no optional chain on a field the type says is always present. */
  protected readonly parentCount = computed(() => this.row()?.parentLotIds?.length ?? 0);

  /**
   * Keeps this page current while somebody else works on the same document —
   * see `liveDocument`. Unsaved edits are never overwritten; the banner asks.
   */
  protected readonly live = liveDocument({
    type: 'erp_stock_lots',
    reload: () => this.store.reload(),
    dirty: () => this.form.dirty,
  });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    effect(() => {
      if (this.store.status() !== 'loaded') return;

      const row = this.holder.row;
      if (!row || row._id === this.row()?._id) return;

      this.row.set(row);
      this.loadItem(row.itemId);
    });
  }

  /**
   * The item's own record, for `paperSpec`.
   *
   * The lot populates `item` with a code, a name and its tracking — enough for a
   * list, and short of the specification this screen is built around.
   */
  private loadItem(itemId: ObjectId): void {
    this.item.set(null);
    this.items
      .get(itemId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (item) => this.item.set(item),
        // A missing item is not worth a banner: the comparison simply has one
        // column instead of two, and the measured half still reads.
        error: () => this.item.set(null),
      });
  }

  // ── actions ───────────────────────────────────────────────────────────────

  /**
   * The quality decision.
   *
   * Rejecting is confirmed and the others are not: a rejection takes the lot out
   * of production, and it is the one of the three a mis-click makes expensive.
   * The server stamps who decided and when.
   */
  protected decide(qcStatus: LotQcStatus): void {
    const row = this.row();
    if (!row) return;

    const decision = () =>
      this.api.update(row._id, { qcStatus }).pipe(takeUntilDestroyed(this.destroyRef));

    const announce = () => {
      this.toaster.show({
        icon: qcStatus === 'rejected' ? 'x' : 'check-mark',
        message: this.transloco.translate('factory.stockLots.qcSaved', {
          status: this.transloco.translate(`factory.lotQcStatus.${qcStatus}`),
        }),
        type: qcStatus === 'rejected' ? 'error' : 'success',
      });
      // Reload rather than patch the signal: the server stamps `qcDecidedAt`
      // and `qcDecidedBy`, and the form's own `qcStatus` control has to follow.
      this.store.reload();
    };

    if (qcStatus !== 'rejected') {
      decision().subscribe(announce);
      return;
    }

    void this.confirm
      .ask({
        titleKey: 'factory.stockLots.rejectTitle',
        messageKey: 'factory.stockLots.rejectMessage',
        color: 'error',
        action: decision,
      })
      .then((done) => {
        if (done) announce();
      });
  }

  /** The label carries `barcode || code` — the same string `/scan` matches. */
  protected printLabel(): void {
    const row = this.row();
    if (!row) return;
    this.modalService.open(LotLabelsModal, { data: { lots: [row] } }, 'top');
  }

  protected openTrace(): void {
    const row = this.row();
    if (!row) return;
    void this.router.navigate(['/inventory/stock-lots', row._id, 'trace']);
  }

  /**
   * Refused server-side once the lot has posted movements — they would name a
   * lot that no longer lists. The button is hidden in that case, and the 422 is
   * handled anyway.
   */
  protected remove(): void {
    const row = this.row();
    if (!row) return;

    void this.confirm
      .ask({
        titleKey: 'factory.stockLots.deleteTitle',
        messageKey: 'factory.stockLots.deleteMessage',
        color: 'error',
        action: () =>
          this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.stockLots.deleted'),
          type: 'error',
        });
        // Back to the register: the record this page is about no longer exists.
        void this.router.navigate(['/inventory/stock-lots']);
      });
  }
}
