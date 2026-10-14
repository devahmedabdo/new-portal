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
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { AccountsApi } from '../../accounting/data-access/accounting.api';
import { AccountLookup } from '../../accounting/data-access/accounting.models';
import { ExpenseCategoriesApi } from '../data-access/expenses.api';
import {
  ExpenseCategoryPayload,
  ExpenseCategoryRow,
} from '../data-access/expenses.models';

interface CategoryModalData {
  value: string;
}

/**
 * Create or edit an expense category.
 *
 * ## The account picker is SCOPED, and that is the whole form
 *
 * Only leaf, active **expense** accounts are offered. An expense booked to a
 * revenue or a liability account *balances perfectly* — the voucher saves, the
 * trial balance's columns match, and the income statement reports the wrong
 * figure with nothing anywhere saying so. The server refuses it; this picker
 * makes sure nobody is offered the choice in the first place.
 *
 * The scope is applied here rather than through `<sa-select api="accounts">`,
 * because that component concatenates its extra filter into a URL that already
 * carries `?search=` — so a scope passed that way breaks the moment somebody
 * types. `/accounts/lookup` already excludes group headings and retired
 * accounts server-side; the TYPE is the half that has to be filtered here.
 *
 * ## The department is a default, not a rule
 *
 * It is copied onto a voucher line that states none, and any line may override
 * it — the maintenance department buys most of the fuel and occasionally the
 * lorry does. Changing it here never re-attributes a voucher already written.
 */
@Component({
  selector: 'app-expense-category-form-modal',
  templateUrl: './expense-category-form-modal.html',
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
    Alert,
    StatusChanger,
  ],
  providers: [
    provideFormStore<ExpenseCategoryRow | null, ExpenseCategoryRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          // A nested group, with its own `formGroupName` in the template: a
          // dotted `formControlName="name.ar"` compiles and then throws while
          // rendering, which kills the whole modal.
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          accountId: fb.control<ObjectId | null>(null, Validators.required),
          departmentId: fb.control<ObjectId | null>(null),
          description: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<CategoryModalData>(DIALOG_DATA);
        return value === 'new'
          ? of(null)
          : inject(ExpenseCategoriesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              accountId: String(row.accountId),
              departmentId: row.departmentId ? String(row.departmentId) : null,
              description: row.description ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              accountId: null,
              departmentId: null,
              description: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(ExpenseCategoriesApi);

        const body: ExpenseCategoryPayload = {
          name: v.name,
          accountId: v.accountId,
          // Only when set: an empty string would reach the server as an
          // invalid ObjectId rather than as "no default department".
          departmentId: v.departmentId || undefined,
          description: String(v.description ?? '').trim(),
          isActive: Boolean(v.isActive),
        };

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.expenseCategories.saved',
      embedded: true,
    }),
  ],
})
export class ExpenseCategoryFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    ExpenseCategoryRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew =
    inject<CategoryModalData>(DIALOG_DATA).value === 'new';

  private readonly accountsApi = inject(AccountsApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  private readonly accounts = signal<AccountLookup[]>([]);

  /**
   * Expense accounts only.
   *
   * `/accounts/lookup` already drops group headings and retired accounts, so
   * the type is the only scope left — and it is the one that matters: an
   * expense on a revenue account is the mistake that still balances.
   */
  protected readonly expenseAccounts = computed(() =>
    this.accounts().filter((row) => row.type === 'expense'),
  );

  /**
   * A chart with no expense accounts at all.
   *
   * Worth saying out loud rather than showing an empty picker, which reads as
   * "still loading" — this catalogue cannot be built until somebody adds the
   * 5xxx branch to the chart of accounts.
   */
  protected readonly noExpenseAccounts = computed(
    () => this.accounts().length > 0 && this.expenseAccounts().length === 0,
  );

  constructor() {
    this.accountsApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.accounts.set(rows));

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
