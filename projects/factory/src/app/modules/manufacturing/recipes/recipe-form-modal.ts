import { DIALOG_DATA } from '@angular/cdk/dialog';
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
import { TranslocoDirective } from '@jsverse/transloco';
import { of, tap } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Option, SaControl, Select, TooltipDirective } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { RecipesApi } from '../data-access/manufacturing.api';
import {
  formatPercent,
  formatQuantity,
  RecipeEnums,
  RecipeLineType,
  RecipePayload,
  RecipeRow,
  recipeIsEditable,
  recipeTone,
} from '../data-access/manufacturing.models';

interface RecipeModalData {
  value: string;
}

interface RecipeHolder {
  array: FormArray<FormGroup> | null;
  row: RecipeRow | null;
}

const RECIPE_HOLDER = new InjectionToken<RecipeHolder>('recipe-holder');

/** A furnish line — the material, chemical, additive or water that goes in. */
function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    itemId: fb.control<ObjectId | null>(null),
    label: fb.control(''),
    lineType: fb.control<RecipeLineType>('material'),
    quantity: fb.control<number | null>(null, [
      Validators.required,
      Validators.min(0.000001),
    ]),
    dosage: fb.control<number | null>(null),
    dosageUnit: fb.control(''),
    expectedLossPercent: fb.control<number | null>(null),
    notes: fb.control(''),
  });
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The recipe editor — the formula, stated **per one output batch**.
 *
 * ## Quantities are per `outputQuantity`, not per tonne of anything else
 *
 * `outputQuantity` is usually 1000, one tonne in kilogrammes, and every line is
 * "how much of this goes into ONE of those". A production order scales the whole
 * set by a single factor. Stating a line per anything else makes that factor
 * wrong and nothing downstream can detect it, so the batch size sits at the top
 * of the form and the furnish panel repeats it.
 *
 * ## The share preview counts MATERIAL lines only
 *
 * "70% old corrugated" is a share of the FURNISH. 35 kg of starch per tonne is a
 * dosage, and letting it into the denominator would quietly restate every
 * furnish percentage the mill knows by heart. The server derives `sharePercent`
 * over material lines only; this preview mirrors exactly that rule, and it is a
 * PREVIEW — what gets sent is never a share, only the quantity behind it.
 *
 * ## A draft edits. Anything else opens read-only.
 *
 * An active recipe is what past batches were made against. The server refuses
 * the PATCH, so the form does not offer it: the header says the way to change a
 * formula is a new version, which is a button on the list.
 */
@Component({
  selector: 'app-recipe-form-modal',
  templateUrl: './recipe-form-modal.html',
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
    Btn,
    Badge,
    Alert,
    TooltipDirective,
  ],
  providers: [
    {
      provide: RECIPE_HOLDER,
      useFactory: (): RecipeHolder => ({ array: null, row: null }),
    },
    provideFormStore<RecipeRow | null, RecipeRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          productId: fb.control<ObjectId | null>(null, Validators.required),
          outputQuantity: fb.control<number | null>(1000, [
            Validators.required,
            Validators.min(0.000001),
          ]),
          productionLineId: fb.control<ObjectId | null>(null),
          expectedYieldPercent: fb.control<number | null>(null),
          grade: fb.control(''),
          targetGsm: fb.control<number | null>(null),
          targetWidth: fb.control<number | null>(null),
          waterPerUnit: fb.control<number | null>(null),
          notes: fb.control(''),
          lines: fb.array([] as FormGroup[]),
        });

        inject(RECIPE_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      load: () => {
        const { value } = inject<RecipeModalData>(DIALOG_DATA);
        const fb = inject(NonNullableFormBuilder);
        const holder = inject(RECIPE_HOLDER);

        if (value === 'new') {
          // One empty material line: a recipe with no furnish is not a thing,
          // and an empty array reads as a broken form rather than as a start.
          holder.array?.push(lineGroup(fb));
          return of(null);
        }

        return inject(RecipesApi)
          .get(value)
          .pipe(
            tap((row) => {
              holder.row = row;
              const array = holder.array;
              if (!array) return;
              // Grown before the patch — `FormArray.patchValue` drops values
              // past the current length.
              const wanted = row.lines?.length ?? 0;
              while (array.length < wanted) array.push(lineGroup(fb));
              while (array.length > wanted) array.removeAt(array.length - 1);
            }),
          );
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              productId: row.productId,
              outputQuantity: row.outputQuantity,
              productionLineId: row.productionLineId ?? null,
              expectedYieldPercent: row.expectedYieldPercent ?? null,
              grade: row.grade ?? '',
              targetGsm: row.targetGsm ?? null,
              targetWidth: row.targetWidth ?? null,
              waterPerUnit: row.waterPerUnit ?? null,
              notes: row.notes ?? '',
              lines: (row.lines ?? []).map((line) => ({
                itemId: line.itemId ?? null,
                label: line.label ?? '',
                lineType: line.lineType,
                quantity: line.quantity,
                dosage: line.dosage ?? null,
                dosageUnit: line.dosageUnit ?? '',
                expectedLossPercent: line.expectedLossPercent ?? null,
                notes: line.notes ?? '',
              })),
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              productId: null,
              outputQuantity: 1000,
              productionLineId: null,
              expectedYieldPercent: null,
              grade: '',
              targetGsm: null,
              targetWidth: null,
              waterPerUnit: null,
              notes: '',
              lines: [],
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(RecipesApi);

        const body: RecipePayload = {
          name: v.name,
          productId: v.productId,
          outputQuantity: num(v.outputQuantity),
          productionLineId: v.productionLineId || undefined,
          expectedYieldPercent: num(v.expectedYieldPercent),
          grade: String(v.grade ?? '').trim() || undefined,
          targetGsm: num(v.targetGsm),
          targetWidth: num(v.targetWidth),
          waterPerUnit: num(v.waterPerUnit),
          notes: String(v.notes ?? '').trim() || undefined,
          lines: (v.lines ?? [])
            .filter((line: any) => num(line.quantity) !== null)
            .map((line: any) => ({
              // A water line takes no item — many mills do not stock it.
              itemId: line.itemId || undefined,
              label: String(line.label ?? '').trim() || undefined,
              lineType: line.lineType,
              quantity: num(line.quantity)!,
              dosage: num(line.dosage),
              dosageUnit: String(line.dosageUnit ?? '').trim() || undefined,
              expectedLossPercent: num(line.expectedLossPercent),
              notes: String(line.notes ?? '').trim() || undefined,
            })),
        };

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.recipes.saved',
      embedded: true,
    }),
  ],
})
export class RecipeFormModal {
  protected readonly percent = formatPercent;
  protected readonly quantity = formatQuantity;
  protected readonly tone = recipeTone;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    RecipeRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<RecipeModalData>(DIALOG_DATA).value === 'new';

  private readonly holder = inject(RECIPE_HOLDER);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(RecipesApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<RecipeEnums>({ statuses: [], lineTypes: [] });
  protected readonly loaded = signal<RecipeRow | null>(null);

  private readonly formTick = signal(0);

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }

  /** A draft edits; anything else is what past batches were made against. */
  protected readonly readOnly = computed(() => {
    const row = this.loaded();
    return Boolean(row) && !recipeIsEditable(row!);
  });

  /** The batch every quantity below is stated against. */
  protected readonly batchSize = computed(() => {
    this.formTick();
    return num(this.form.get('outputQuantity')?.value) ?? 0;
  });

  /**
   * The furnish — MATERIAL lines only, and the denominator of every share.
   *
   * Mirrors the server exactly. Summing all the lines here instead would put
   * starch and water into the percentages a mill reads as its blend.
   */
  protected readonly furnishTotal = computed(() => {
    this.formTick();
    return this.lines.controls
      .filter((line) => line.get('lineType')!.value === 'material')
      .reduce((sum, line) => sum + (num(line.get('quantity')!.value) ?? 0), 0);
  });

  /** Every line, which is what the batch actually weighs going in. */
  protected readonly totalInput = computed(() => {
    this.formTick();
    return this.lines.controls.reduce(
      (sum, line) => sum + (num(line.get('quantity')!.value) ?? 0),
      0,
    );
  });

  /** The complement of the yield — never a stored column, here or on the server. */
  protected readonly expectedWaste = computed(() => {
    this.formTick();
    const yieldPercent = num(this.form.get('expectedYieldPercent')?.value);
    return yieldPercent == null ? null : 100 - yieldPercent;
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
      this.store.status();
      const row = this.holder.row;
      if (row && this.loaded() !== row) {
        this.loaded.set(row);
        if (!recipeIsEditable(row)) this.form.disable({ emitEvent: false });
      }
    });
  }

  /**
   * The share of the furnish this line carries — **a preview of what the server
   * will derive**, over material lines only.
   *
   * `null` on a chemical, additive or water line, deliberately: those are
   * dosages against the batch, not parts of the blend.
   */
  protected sharePercent(index: number): number | null {
    this.formTick();
    const line = this.lines.at(index);
    if (line.get('lineType')!.value !== 'material') return null;
    const total = this.furnishTotal();
    if (!total) return null;
    return ((num(line.get('quantity')!.value) ?? 0) * 100) / total;
  }

  protected typeOf(index: number): RecipeLineType {
    this.formTick();
    return this.lines.at(index).get('lineType')!.value as RecipeLineType;
  }

  /** Every line but water needs an item, or it never reaches the ledger. */
  protected itemMissing(index: number): boolean {
    this.formTick();
    if (this.typeOf(index) === 'water') return false;
    return !this.lines.at(index).get('itemId')!.value;
  }

  protected addLine(): void {
    if (this.readOnly()) return;
    this.lines.push(lineGroup(this.fb));
  }

  protected removeLine(index: number): void {
    if (this.readOnly()) return;
    this.lines.removeAt(index);
  }
}
