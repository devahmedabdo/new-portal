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
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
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
  Kpi,
  Loading,
  Option,
  SaControl,
  Select,
  Selection,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import { switchMap, tap } from 'rxjs';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { ViewField } from '../../../shared/view-field/view-field';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { ItemsApi, UnitsApi } from '../data-access/inventory.api';
import {
  ItemEnums,
  ItemPayload,
  ItemRow,
  ItemTracking,
  ItemType,
  PaperSpec,
  UnitLookup,
  usableValue,
} from '../data-access/inventory.models';
import { StockReportsApi } from '../data-access/stock.api';
import { formatQuantity, StockValuation } from '../data-access/stock.models';
import { MoneyPipe } from '../../../shared/money.pipe';

/** Carries the loaded row out of the `load` factory — the house pattern. */
interface ItemHolder {
  row: ItemRow | null;
}

const ITEM_HOLDER = new InjectionToken<ItemHolder>('item-details-holder');

/** Blank numeric input yields `''` or `null`; neither should reach the API. */
function num(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Drop the empty fields so an untouched paper block is omitted, not sent blank. */
function cleanPaperSpec(raw: Record<string, unknown> | null | undefined): PaperSpec | undefined {
  const grade = String(raw?.['grade'] ?? '').trim();
  const spec: PaperSpec = {
    grade: grade || undefined,
    gsm: num(raw?.['gsm']),
    width: num(raw?.['width']),
    reelDiameter: num(raw?.['reelDiameter']),
    coreDiameter: num(raw?.['coreDiameter']),
    bf: num(raw?.['bf']),
    cmt: num(raw?.['cmt']),
    moisture: num(raw?.['moisture']),
    brightness: num(raw?.['brightness']),
  };
  const filled = Object.entries(spec).filter(([, v]) => v !== undefined);
  return filled.length ? (Object.fromEntries(filled) as PaperSpec) : undefined;
}

/**
 * `minStock` may not exceed `maxStock` — the server's own rule, reported on
 * `minStock`.
 *
 * Mirrored rather than invented: the 422 exists, and a form that lets the save
 * go out only to have it bounce teaches the user that the screen is unreliable.
 * The error is set on the same control the server names, so the two agree about
 * where the problem is.
 */
function stockBandValidator(group: AbstractControl): ValidationErrors | null {
  const min = num(group.get('minStock')?.value);
  const max = num(group.get('maxStock')?.value);
  const control = group.get('minStock');
  if (!control) return null;

  const invalid = min !== undefined && max !== undefined && min > max;
  const existing = { ...(control.errors ?? {}) };

  if (invalid) {
    control.setErrors({ ...existing, minAboveMax: true });
  } else if (existing['minAboveMax']) {
    delete existing['minAboveMax'];
    control.setErrors(Object.keys(existing).length ? existing : null);
  }
  return null;
}

/**
 * One item, whole (`/inventory/items/:id`).
 *
 * ## Why this is a page and not the modal it replaced
 *
 * The catalogue record is twenty-four fields across four unrelated subjects:
 * what the thing IS, which units measure it, how much of it to keep, and — for
 * paper — nine laboratory properties. They are established at different times by
 * different people: a product is added the day it is first bought, its reorder
 * level after a season of consumption, its paper spec by whoever runs the lab.
 *
 * A modal holding all of it asked the first of those three people for the other
 * two's answers, and got placeholders. A placeholder reorder level is worse than
 * an empty one, because it makes the below-reorder report confidently wrong.
 *
 * So adding is five fields in a dialog ({@link ItemFormModal}) and the rest is
 * here, in sections that can be filled in when their answer exists.
 *
 * ## The unit rule shapes half this screen
 *
 * An item has up to three units, and **all three must sit in the same
 * dimension** — a purchase or sales unit from another dimension has no
 * conversion factor to the base, and "3 metres of a product measured in
 * kilograms" is not a quantity. `/units/lookup` returns `dimension` on every row
 * precisely so a client can enforce it, so the dependent pickers offer only
 * units sharing the base's dimension. That turns a 422 into an input that cannot
 * be made.
 *
 * The server checks the MERGED record on update, not just the fields sent — so
 * changing the base clears the other two rather than leaving behind a pair that
 * would fail the save for a reason the user cannot see.
 *
 * ## The stock figures are read, not stored
 *
 * Quantity on hand, its value and the moving average come from
 * `/stock-reports/valuation`, which aggregates the movements per request. They
 * are shown because "what do we have of this, and what is it worth" is the first
 * question anybody opens a product for — and gated on `stockMovementsView`,
 * which is a different grant from `itemsView`: a catalogue clerk may maintain
 * the record without being allowed to see the money.
 */
@Component({
  selector: 'app-item-details-page',
  templateUrl: './item-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    LocalizedPipe,
    HasPermDirective,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Selection,
    Card,
    Kpi,
    Badge,
    Btn,
    Alert,
    Loading,
    TooltipDirective,
    ViewField,
    StatusBadge,
    MoneyPipe,
  ],
  providers: [
    { provide: ITEM_HOLDER, useFactory: (): ItemHolder => ({ row: null }) },
    provideFormStore<ItemRow, ItemRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group(
          {
            code: fb.control(''),
            name: fb.group({
              ar: fb.control('', Validators.required),
              en: fb.control('', Validators.required),
            }),
            categoryId: fb.control<ObjectId | null>(null, Validators.required),
            type: fb.control<ItemType | null>(null, Validators.required),
            baseUomId: fb.control<ObjectId | null>(null, Validators.required),
            purchaseUomId: fb.control<ObjectId | null>(null),
            salesUomId: fb.control<ObjectId | null>(null),
            tracking: fb.control<ItemTracking>('none'),
            reorderLevel: fb.control<number | null>(null),
            minStock: fb.control<number | null>(null),
            maxStock: fb.control<number | null>(null),
            standardCost: fb.control<number | null>(null),
            barcode: fb.control(''),
            notes: fb.control(''),
            isActive: fb.control(true),
            paperSpec: fb.group({
              grade: fb.control(''),
              gsm: fb.control<number | null>(null),
              width: fb.control<number | null>(null),
              reelDiameter: fb.control<number | null>(null),
              coreDiameter: fb.control<number | null>(null),
              bf: fb.control<number | null>(null),
              cmt: fb.control<number | null>(null),
              moisture: fb.control<number | null>(null),
              brightness: fb.control<number | null>(null),
            }),
          },
          { validators: stockBandValidator },
        );
      },
      /*
       * `paramMap`, not `snapshot`: the page can navigate to itself, and the
       * router reuses the component — a snapshot goes on showing the first id
       * while the URL says another.
       */
      load: () => {
        const holder = inject(ITEM_HOLDER);
        const api = inject(ItemsApi);

        return inject(ActivatedRoute).paramMap.pipe(
          switchMap((params) => api.get(params.get('id') as ObjectId)),
          tap((row) => (holder.row = row)),
        );
      },
      toForm: (row) => ({
        code: row.code ?? '',
        name: row.name,
        categoryId: row.categoryId,
        type: row.type,
        baseUomId: row.baseUomId,
        purchaseUomId: row.purchaseUomId ?? null,
        salesUomId: row.salesUomId ?? null,
        tracking: row.tracking ?? 'none',
        reorderLevel: row.reorderLevel ?? null,
        minStock: row.minStock ?? null,
        maxStock: row.maxStock ?? null,
        standardCost: row.standardCost ?? null,
        barcode: row.barcode ?? '',
        notes: row.notes ?? '',
        isActive: row.isActive,
        paperSpec: {
          grade: row.paperSpec?.grade ?? '',
          gsm: row.paperSpec?.gsm ?? null,
          width: row.paperSpec?.width ?? null,
          reelDiameter: row.paperSpec?.reelDiameter ?? null,
          coreDiameter: row.paperSpec?.coreDiameter ?? null,
          bf: row.paperSpec?.bf ?? null,
          cmt: row.paperSpec?.cmt ?? null,
          moisture: row.paperSpec?.moisture ?? null,
          brightness: row.paperSpec?.brightness ?? null,
        },
      }),
      submit: (value) => {
        const v = value as Record<string, any>;
        const holder = inject(ITEM_HOLDER);

        const body: ItemPayload = {
          name: v['name'] as LocalizedText,
          categoryId: v['categoryId'],
          type: v['type'],
          baseUomId: v['baseUomId'],
          purchaseUomId: v['purchaseUomId'] || null,
          salesUomId: v['salesUomId'] || null,
          tracking: v['tracking'],
          paperSpec: cleanPaperSpec(v['paperSpec']) ?? null,
          reorderLevel: num(v['reorderLevel']) ?? null,
          minStock: num(v['minStock']) ?? null,
          maxStock: num(v['maxStock']) ?? null,
          standardCost: num(v['standardCost']) ?? null,
          // `''` clears it; `null` would read as "leave unchanged".
          barcode: String(v['barcode'] ?? '').trim(),
          notes: String(v['notes'] ?? '').trim(),
          isActive: v['isActive'],
        };

        const code = String(v['code'] ?? '').trim().toUpperCase();
        if (code) body.code = code;

        return inject(ItemsApi).update(holder.row!._id, body);
      },
      successToastKey: 'factory.items.saved',
      embedded: true,
    }),
  ],
})
export class ItemDetailsPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;
  protected readonly quantity = formatQuantity;

  protected readonly store = inject(FormStoreProvider) as FormStore<ItemRow, ItemRow>;
  protected readonly form = this.store.form;

  private readonly holder = inject(ITEM_HOLDER);
  private readonly api = inject(ItemsApi);
  private readonly units = inject(UnitsApi);
  private readonly reports = inject(StockReportsApi);
  private readonly permissions = inject(PermissionsService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * The loaded row.
   *
   * `FormStore` exposes the form, not the record behind it, so it rides out of
   * the `load` factory on the injected holder and is published from an effect on
   * `status()`. A `queueMicrotask` would fire before the request returns.
   */
  protected readonly row = signal<ItemRow | null>(null);

  protected readonly enums = signal<ItemEnums>({ types: [], tracking: [] });

  /**
   * Fetched here rather than bound through `<sa-select api="units">` because the
   * dependent pickers need each row's `dimension` to filter on it — which the
   * component only exposes to its own template.
   */
  protected readonly allUnits = signal<UnitLookup[]>([]);

  /** What the ledger says this item holds. Null while unknown or not permitted. */
  protected readonly valuation = signal<StockValuation | null>(null);

  protected readonly loading = computed(() => this.store.status() === 'loading');

  /**
   * The form's value, mirrored into a signal.
   *
   * A `FormGroup` is not a signal, so a `computed` that reads `form.get(x).value`
   * is evaluated once and never again — which is exactly how the dependent unit
   * pickers came up empty and the min/max warning never appeared, while the
   * underlying values were perfectly correct. Everything derived from the form
   * reads THIS.
   */
  private readonly formValue = signal<Record<string, unknown>>({});

  private readonly baseUomId = computed(
    () => (this.formValue()['baseUomId'] as ObjectId | null) ?? null,
  );

  private readonly itemType = computed(
    () => (this.formValue()['type'] as ItemType | null) ?? null,
  );

  /** The dimension the whole item is anchored to, once a base unit is chosen. */
  protected readonly baseDimension = computed(
    () => this.allUnits().find((unit) => unit._id === this.baseUomId())?.dimension ?? null,
  );

  /**
   * The only units a purchase or sales role may take: same dimension as the
   * base, so a conversion factor exists.
   */
  protected readonly convertibleUnits = computed(() => {
    const dimension = this.baseDimension();
    if (!dimension) return [];
    return this.allUnits().filter((unit) => unit.dimension === dimension);
  });

  protected readonly hasBase = computed(() => this.baseUomId() !== null);

  /** Paper fields are usually meaningless outside these two types. */
  protected readonly paperOpen = signal(false);
  protected readonly suggestsPaper = computed(() => {
    const type = this.itemType();
    return type === 'semi_finished' || type === 'finished_good';
  });

  /**
   * `minStock` above `maxStock` — the server's rule, shown before the save.
   *
   * Derived from the mirrored VALUE rather than from the control's error, so the
   * banner is reactive. The validator still sets the error, which is what keeps
   * the form invalid and the save bar disabled; this only decides what is said.
   */
  protected readonly stockBandInvalid = computed(() => {
    const min = num(this.formValue()['minStock']);
    const max = num(this.formValue()['maxStock']);
    return min !== undefined && max !== undefined && min > max;
  });

  constructor() {
    this.units
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((units) => this.allUnits.set(units));

    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    /*
     * ONE subscription for the whole form: it refreshes the mirror every
     * computed reads, and runs the two side effects that need the PREVIOUS base
     * unit — which a computed cannot give.
     */
    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        const previousBase = this.baseUomId();
        const wasPaper = this.suggestsPaper();

        this.formValue.set(this.form.getRawValue() as Record<string, unknown>);

        const base = this.baseUomId();
        if (previousBase && previousBase !== base) this.clearIncompatibleUnits();
        this.syncDependentUnitState();

        // Opened as a suggestion, never closed automatically — a user who filled
        // the block in and then corrected the type must not watch it disappear.
        if (!wasPaper && this.suggestsPaper()) this.paperOpen.set(true);
      });

    effect(() => {
      if (this.store.status() !== 'loaded') return;

      const row = this.holder.row;
      if (!row || row._id === this.row()?._id) return;

      this.row.set(row);
      // Seeded explicitly rather than trusted to `valueChanges`: whether the
      // store's patch emits is its business, and the pickers must be right the
      // first time the page paints.
      this.formValue.set(this.form.getRawValue() as Record<string, unknown>);
      this.syncDependentUnitState();
      if (this.suggestsPaper()) this.paperOpen.set(true);
      // An item that already carries a spec opens with the block visible,
      // whatever its type — the readings are there and hiding them is a lie.
      if (row.paperSpec && Object.keys(row.paperSpec).length) this.paperOpen.set(true);
      this.loadValuation(row._id);
    });

    this.syncDependentUnitState();
  }

  /**
   * What the ledger says the factory holds of this item.
   *
   * Gated on `stockMovementsView` rather than merely tolerating the 403: a
   * request nobody is allowed to make is a request not worth sending, and the
   * tiles are hidden either way.
   */
  private loadValuation(itemId: ObjectId): void {
    this.valuation.set(null);
    if (!this.permissions.has(PERM.stockMovementsView)) return;

    this.reports
      .valuation({ itemId })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => this.valuation.set(result),
        // An item that has never moved is a legitimate answer, not a banner.
        error: () => this.valuation.set(null),
      });
  }

  protected togglePaper(): void {
    this.paperOpen.update((open) => !open);
  }

  /**
   * Enable the purchase and sales pickers only once a base unit anchors them.
   *
   * Done from here rather than with a `[disabled]` binding: `formControlName`
   * claims that input too, so binding it logs Angular's reactive-forms warning
   * on every render. Disabled controls still appear in `getRawValue()`, which is
   * what the store submits, so nothing is dropped from the payload.
   */
  private syncDependentUnitState(): void {
    const enabled = this.hasBase();
    for (const field of ['purchaseUomId', 'salesUomId'] as const) {
      const control = this.form.get(field);
      if (!control) continue;
      if (enabled && control.disabled) control.enable({ emitEvent: false });
      else if (!enabled && control.enabled) control.disable({ emitEvent: false });
    }
  }

  /**
   * Drop a purchase or sales unit that no longer shares the base dimension.
   *
   * The server validates the merged record, so leaving a stale one behind would
   * fail the save with an error pointing at a field the user never touched.
   */
  private clearIncompatibleUnits(): void {
    const allowed = new Set(this.convertibleUnits().map((unit) => unit._id));
    for (const field of ['purchaseUomId', 'salesUomId'] as const) {
      const control = this.form.get(field);
      const value = control?.value as ObjectId | null;
      if (value && !allowed.has(value)) control?.setValue(null);
    }
  }

  /** The item's own ledger — every movement of it, with a running balance. */
  protected openLedger(): void {
    const row = this.row();
    if (!row) return;
    void this.router.navigate(['/inventory/stock/ledger', row._id]);
  }

  protected remove(): void {
    const row = this.row();
    if (!row) return;

    void this.confirm
      .ask({
        titleKey: 'factory.items.deleteTitle',
        messageKey: 'factory.items.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.items.deleted'),
          type: 'error',
        });
        void this.router.navigate(['/inventory/items']);
      });
  }
}
