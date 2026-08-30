import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Alert, Option, SaControl, Select, Selection } from '@space-ui/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { ItemsApi, UnitsApi } from '../data-access/inventory.api';
import {
  ItemEnums,
  ItemPayload,
  ItemRow,
  ItemTracking,
  ItemType,
  PaperSpec,
  UnitLookup,
} from '../data-access/inventory.models';

interface ItemModalData {
  value: string;
}

interface ItemFormValue {
  id: ObjectId | null;
  code: string;
  name: LocalizedText;
  categoryId: ObjectId;
  type: ItemType;
  baseUomId: ObjectId;
  purchaseUomId: ObjectId | null;
  salesUomId: ObjectId | null;
  tracking: ItemTracking;
  paperSpec: Record<keyof PaperSpec, string | number | null>;
  reorderLevel: number | null;
  minStock: number | null;
  maxStock: number | null;
  standardCost: number | null;
  barcode: string;
  notes: string;
  isActive: boolean;
}

/** Blank numeric input yields `''` or `null`; neither should reach the API. */
function num(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Drop the empty fields so an untouched paper block is omitted, not sent blank. */
function cleanPaperSpec(raw: ItemFormValue['paperSpec']): PaperSpec | undefined {
  const grade = String(raw?.grade ?? '').trim();
  const spec: PaperSpec = {
    grade: grade || undefined,
    gsm: num(raw?.gsm),
    width: num(raw?.width),
    reelDiameter: num(raw?.reelDiameter),
    coreDiameter: num(raw?.coreDiameter),
    bf: num(raw?.bf),
    cmt: num(raw?.cmt),
    moisture: num(raw?.moisture),
    brightness: num(raw?.brightness),
  };
  const filled = Object.entries(spec).filter(([, v]) => v !== undefined);
  return filled.length ? (Object.fromEntries(filled) as PaperSpec) : undefined;
}

/**
 * Create or edit an item.
 *
 * THE UNIT RULE is what shapes this form. An item has up to three units — a
 * required `baseUomId` that says what every stored quantity means, plus an
 * optional purchase and sales unit — and all three must sit in the same
 * DIMENSION, because a unit from another dimension has no conversion factor to
 * the base. "3 metres of a product measured in kilograms" is not a quantity.
 *
 * `/units/lookup` returns `dimension` on every row precisely so a client can
 * enforce that, so the purchase and sales pickers here list only units sharing
 * the chosen base dimension. That turns a 422 into an input that cannot be
 * made.
 *
 * The server runs its check against the MERGED record on update, not just the
 * fields sent — changing only `baseUomId` is still validated against the sales
 * unit already stored. So changing the base here clears the other two rather
 * than leaving a pair behind that would fail the save for reasons the user
 * cannot see.
 *
 * The paper block is opened by default for the two types where it usually
 * applies, but nothing in the API restricts it, so it can be opened on any item.
 */
@Component({
  selector: 'app-item-form-modal',
  templateUrl: './item-form-modal.html',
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
    Selection,
    Alert,
  ],
  providers: [
    provideFormStore<ItemRow | null, ItemRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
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
          reorderLevel: fb.control<number | null>(null),
          minStock: fb.control<number | null>(null),
          maxStock: fb.control<number | null>(null),
          standardCost: fb.control<number | null>(null),
          barcode: fb.control(''),
          notes: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<ItemModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(ItemsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              categoryId: row.categoryId,
              type: row.type,
              baseUomId: row.baseUomId,
              purchaseUomId: row.purchaseUomId ?? null,
              salesUomId: row.salesUomId ?? null,
              tracking: row.tracking ?? 'none',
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
              reorderLevel: row.reorderLevel ?? null,
              minStock: row.minStock ?? null,
              maxStock: row.maxStock ?? null,
              standardCost: row.standardCost ?? null,
              barcode: row.barcode ?? '',
              notes: row.notes ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' },
              categoryId: null,
              type: null,
              baseUomId: null,
              purchaseUomId: null,
              salesUomId: null,
              tracking: 'none',
              paperSpec: {
                grade: '',
                gsm: null,
                width: null,
                reelDiameter: null,
                coreDiameter: null,
                bf: null,
                cmt: null,
                moisture: null,
                brightness: null,
              },
              reorderLevel: null,
              minStock: null,
              maxStock: null,
              standardCost: null,
              barcode: '',
              notes: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as unknown as ItemFormValue;
        const api = inject(ItemsApi);

        const body: ItemPayload = {
          name: v.name,
          categoryId: v.categoryId,
          type: v.type,
          baseUomId: v.baseUomId,
          purchaseUomId: v.purchaseUomId || null,
          salesUomId: v.salesUomId || null,
          tracking: v.tracking,
          paperSpec: cleanPaperSpec(v.paperSpec) ?? null,
          reorderLevel: num(v.reorderLevel) ?? null,
          minStock: num(v.minStock) ?? null,
          maxStock: num(v.maxStock) ?? null,
          standardCost: num(v.standardCost) ?? null,
          // `''` clears it; `null` would read as "leave unchanged".
          barcode: v.barcode?.trim() ?? '',
          notes: v.notes?.trim() ?? '',
          isActive: v.isActive,
        };
        const code = v.code?.trim().toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.items.saved',
      embedded: true,
    }),
  ],
})
export class ItemFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<ItemRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ItemModalData>(DIALOG_DATA).value === 'new';

  private readonly units = inject(UnitsApi);
  private readonly items = inject(ItemsApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<ItemEnums>({ types: [], tracking: [] });

  /**
   * Fetched here rather than bound through `<sa-select api="units">` because
   * the purchase and sales pickers need each row `dimension` to filter on it —
   * which the component only exposes to its own template.
   */
  protected readonly allUnits = signal<UnitLookup[]>([]);

  /** Mirrors of two controls; a FormControl is not a signal, so computeds need these. */
  private readonly baseUomId = signal<ObjectId | null>(null);
  private readonly itemType = signal<ItemType | null>(null);

  /** The dimension the whole item is anchored to, once a base unit is chosen. */
  protected readonly baseDimension = computed(
    () => this.allUnits().find((u) => u._id === this.baseUomId())?.dimension ?? null,
  );

  /**
   * The only units a purchase or sales role may take: same dimension as the
   * base, so a conversion factor exists. Empty until a base is picked.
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

  constructor() {
    this.units
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((units) => this.allUnits.set(units));

    this.items
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));

    this.form
      .get('type')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((type: ItemType | null) => {
        this.itemType.set(type ?? null);
        // Opened as a suggestion, never closed automatically — a user who
        // filled the block in and then corrected the type must not watch their
        // entries disappear.
        if (this.suggestsPaper()) this.paperOpen.set(true);
      });

    this.form
      .get('baseUomId')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((id: ObjectId | null) => {
        const previous = this.baseUomId();
        this.baseUomId.set(id ?? null);
        if (previous && previous !== id) this.clearIncompatibleUnits();
        this.syncDependentUnitState();
      });

    // The two dependent pickers start closed: with no base there is no
    // dimension, so there is no set of units they could legally offer.
    this.syncDependentUnitState();
  }

  protected togglePaper(): void {
    this.paperOpen.update((open) => !open);
  }

  /**
   * Enable the purchase and sales pickers only once a base unit anchors them.
   *
   * Done from here rather than with a `[disabled]` binding in the template:
   * `formControlName` claims that input too, so binding it would log Angular's
   * reactive-forms `disabled` warning on every render. Disabled controls still
   * appear in `getRawValue()`, which is what the form store submits, so nothing
   * is dropped from the payload.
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
}
