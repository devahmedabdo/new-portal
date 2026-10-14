import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Option, SaControl, Select } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { ItemsApi, UnitsApi } from '../data-access/inventory.api';
import {
  ItemEnums,
  ItemPayload,
  ItemRow,
  ItemType,
  UnitLookup,
} from '../data-access/inventory.models';

/**
 * Add an item to the catalogue — and nothing more.
 *
 * ## Why this is five fields when an item has twenty-four
 *
 * The old form was the whole record in one dialog: two names, a code, a barcode,
 * a category, a type, three units under a dimension rule, a tracking mode, four
 * stock thresholds, a standard cost, nine paper properties, notes and an active
 * switch. Most of it is not known when somebody adds a product — a reorder level
 * is a decision taken after a season of consumption, and the paper block is nine
 * laboratory readings.
 *
 * Asking for all of it at the moment of creation does not get it filled in
 * correctly; it gets it filled in with placeholders, and a placeholder reorder
 * level is worse than an empty one because it makes the below-reorder report
 * confidently wrong.
 *
 * So this collects exactly what `createItemSchema` demands — the two names, the
 * category, the type and the base unit — plus the optional code, and the rest is
 * filled in on the item's own page by whoever knows it. See
 * {@link ItemDetailsPage}.
 *
 * ## The base unit is here, and the other two are not
 *
 * `baseUomId` is required and is the anchor for everything: it says what every
 * stored quantity of this item MEANS, and it cannot be inferred later from data
 * that was already stored against it. The purchase and sales units are optional,
 * default to the base, and are constrained to its dimension — a rule that needs
 * the whole `/units/lookup` list on screen to enforce, which is what the details
 * page has room for.
 *
 * ## Create only
 *
 * There is no `load`, so this has no edit path. Editing an item — and the unit
 * dimension rule that shapes half of it — belongs to `/inventory/items/:id`.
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
  ],
  providers: [
    provideFormStore<null, ItemRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          // A nested group needs its own `formGroupName` in the template —
          // `formControlName="name.ar"` compiles and then throws while
          // rendering, which kills the whole modal.
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          code: fb.control(''),
          categoryId: fb.control<ObjectId | null>(null, Validators.required),
          type: fb.control<ItemType | null>(null, Validators.required),
          baseUomId: fb.control<ObjectId | null>(null, Validators.required),
        });
      },
      submit: (value) => {
        const v = value as Record<string, unknown>;

        /*
         * `tracking`, `isActive` and both dependent units are deliberately not
         * sent: the server defaults tracking to `none`, isActive to `true`, and
         * the purchase and sales units to the base. Sending our own copy of a
         * default is how the two drift.
         */
        const body: ItemPayload = {
          name: v['name'] as LocalizedText,
          categoryId: v['categoryId'] as ObjectId,
          type: v['type'] as ItemType,
          baseUomId: v['baseUomId'] as ObjectId,
        };

        const code = String(v['code'] ?? '').trim().toUpperCase();
        if (code) body.code = code;

        return inject(ItemsApi).create(body);
      },
      successToastKey: 'factory.items.saved',
      embedded: true,
    }),
  ],
})
export class ItemFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, ItemRow>;
  protected readonly form = this.store.form;

  private readonly units = inject(UnitsApi);
  private readonly items = inject(ItemsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<ItemEnums>({ types: [], tracking: [] });

  /**
   * Fetched rather than bound through `<sa-select api="units">` because the
   * details page filters the dependent pickers on each row's `dimension`, and
   * both screens read the same list. Here it is a plain picker.
   */
  protected readonly allUnits = signal<UnitLookup[]>([]);

  constructor() {
    this.units
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((units) => this.allUnits.set(units));

    this.items
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));
  }
}
