import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { of } from 'rxjs';
import { LocalizedPipe } from '@space-core-translate';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Alert, Btn, Option, SaControl, Select, Tab, Tabs, ToastService } from '@space-ui/ui';

import { PRICE_LIST_TYPES } from '../../core/models/lis.enums';
import { LocalizedText, ObjectId } from '../../core/models/lis.models';
import { MoneyPipe } from '../../shared/money/money.pipe';
import { PriceListsApi } from './data-access/test-catalog.api';
import {
  PriceListItem,
  PriceListPayload,
  PriceListRow,
} from './data-access/test-catalog.models';

interface PriceListModalData {
  value: string;
}

/**
 * Create / edit a price list and the per-test prices on it (API guide
 * section 5.4).
 *
 * Items are their own endpoints — `PATCH /:id/items` upserts one test's price
 * and `DELETE /:id/items/:testId` removes it — so the prices tab writes each
 * row immediately rather than batching them into the main save. It is only
 * available once the list exists.
 */
@Component({
  selector: 'app-price-list-form-modal',
  templateUrl: './price-list-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    FormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Btn,
    Alert,
    Tabs,
    Tab,
    LocalizedPipe,
    MoneyPipe,
  ],
  providers: [
    provideFormStore<PriceListRow | null, PriceListRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          type: fb.control<string>('standard', Validators.required),
          isDefault: fb.control(false),
        });
      },
      load: () => {
        const { value } = inject<PriceListModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(PriceListsApi).get(value);
      },
      toForm: (row) =>
        row
          ? { id: row._id, name: row.name, type: row.type, isDefault: row.isDefault }
          : { id: null, name: { ar: '', en: '' }, type: 'standard', isDefault: false },
      submit: (value) => {
        const v = value as {
          id: ObjectId | null;
          name: LocalizedText;
          type: PriceListPayload['type'];
          isDefault: boolean;
        };
        const api = inject(PriceListsApi);
        const body: PriceListPayload = {
          name: v.name,
          type: v.type,
          isDefault: v.isDefault,
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.priceLists.saved',
      embedded: true,
    }),
  ],
})
export class PriceListFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<PriceListRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<PriceListModalData>(DIALOG_DATA).value === 'new';
  protected readonly types = PRICE_LIST_TYPES;

  private readonly api = inject(PriceListsApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Prices already on the list. */
  protected readonly items = signal<PriceListItem[]>([]);
  protected readonly itemCount = computed(() => this.items().length);

  /** The row being added: a test plus its price on this list. */
  protected readonly newTestId = signal<ObjectId | null>(null);
  protected readonly newPrice = signal<number | null>(null);
  protected readonly savingItem = signal(false);

  private readonly listId = signal<ObjectId | null>(null);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close());

    const { value } = inject<PriceListModalData>(DIALOG_DATA);
    if (value !== 'new') {
      this.listId.set(value);
      this.api
        .get(value)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((row) => this.items.set(row.items ?? []));
    }
  }

  /** Test name for a row, whether the item embeds the test or just its id. */
  protected testName(item: PriceListItem): LocalizedText | null {
    return typeof item.testId === 'string' ? null : item.testId.name;
  }

  protected testIdOf(item: PriceListItem): ObjectId {
    return typeof item.testId === 'string' ? item.testId : item.testId._id;
  }

  /** Upsert one test's price — the same endpoint adds and updates. */
  protected saveItem(): void {
    const id = this.listId();
    const testId = this.newTestId();
    const price = this.newPrice();
    if (!id || !testId || price === null || this.savingItem()) return;

    this.savingItem.set(true);
    this.api
      .upsertItem(id, { testId, price })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          this.items.set(row.items ?? []);
          this.newTestId.set(null);
          this.newPrice.set(null);
          this.savingItem.set(false);
          this.toaster.show({
            message: this.transloco.translate('lis.priceLists.itemSaved'),
            icon: 'circle-check',
            type: 'success',
          });
        },
        error: () => this.savingItem.set(false),
      });
  }

  protected removeItem(item: PriceListItem): void {
    const id = this.listId();
    if (!id) return;
    const testId = this.testIdOf(item);

    this.api
      .removeItem(id, testId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() =>
        this.items.update((items) => items.filter((row) => this.testIdOf(row) !== testId)),
      );
  }
}
