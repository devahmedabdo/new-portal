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
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select, Selection, StatusChanger } from '@space/ui';
import { LangService, localize } from '@space/core-translate';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { ViewField } from '../../../shared/view-field/view-field';
import { AccountsApi } from '../data-access/accounting.api';
import {
  ACCOUNT_TYPES,
  AccountLookup,
  AccountNode,
  AccountPayload,
  AccountRow,
  AccountType,
  normalBalanceOf,
} from '../data-access/accounting.models';

interface AccountModalData {
  value: string;
  /** Pre-selected parent, when opened from a heading's *Add sub-account*. */
  parentId?: ObjectId;
  /**
   * The parent's type, which the child MUST carry.
   *
   * Sent with `parentId` so the form opens already correct. Without it the type
   * defaulted to `asset` under every branch, and adding a sub-account to
   * `5100 تكلفة الإنتاج` was refused with `accountTypeMismatch` — after the
   * whole form had been filled in.
   */
  parentType?: AccountType;
}

interface AccountFormValue {
  id: ObjectId | null;
  code: string;
  name: LocalizedText;
  type: AccountType;
  parentId: string;
  isGroup: boolean;
  description: string;
  isActive: boolean;
}

/**
 * Two NON-BREAKING spaces per level.
 *
 * An option list is flat markup, so a chart's depth has to live inside the
 * label. Ordinary spaces collapse in HTML and the indent disappears.
 */
const INDENT = '  ';

/** A parent option: the account, and how deep to indent its label. */
interface ParentOption {
  _id: ObjectId;
  label: string;
  depth: number;
}

/**
 * Create or edit an account.
 *
 * Three things this form does that the others do not.
 *
 * **`code` is required.** Every other ERP entity generates one; an account's
 * number IS the chart's structure — the 1000s are assets, the 5000s expenses —
 * and a reader of a trial balance navigates by it. So there is no "leave blank
 * to generate" hint here, and the field is marked required.
 *
 * **The parent picker searches the SERVER.** `<sa-select api="accounts">` with
 * `server_search` owns the request: the term is debounced, sent as `?search=`
 * and cached by the component, and the rows arrive here through `get_value`.
 * That is what keeps the picker usable on a real chart — the list is never
 * pulled whole — and the server matches the code and BOTH names, which no
 * substring match over one rendered Arabic label could do.
 *
 * Two rules the endpoint cannot carry are applied to what comes back. `type`,
 * because a child must carry its parent's type — an expense under an asset
 * makes every subtotal above it meaningless — and `/accounts/lookup` accepts no
 * filter but the search term. And self plus descendants, which the server
 * cannot know because it is not told which account is being edited.
 *
 * KNOWN GAP: that endpoint forces `isGroup: false` server-side, so it offers
 * LEAVES only — and a parent is normally a heading. `1100 الأصول المتداولة`
 * can never appear here. Posting a child under an unused leaf does promote it,
 * so the picker still works for growing a chart downward; picking an existing
 * heading needs an endpoint that returns groups.
 *
 * **Self and descendants are excluded when editing.** An account under one of
 * its own children is a cycle, and a chart with a loop makes every subtotal
 * above it uncomputable — the server refuses it, and there is no reason to offer
 * it.
 *
 * `normalBalance` is shown but never edited: it is derived from `type`, and two
 * fields that must agree are two fields that will eventually disagree.
 */
@Component({
  selector: 'app-account-form-modal',
  templateUrl: './account-form-modal.html',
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
    ViewField,
    StatusChanger,
  ],
  providers: [
    provideFormStore<AccountRow | null, AccountRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const data = inject<AccountModalData>(DIALOG_DATA);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control('', Validators.required),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          // Seeded from the parent when there is one: a child inherits its
          // type, so `asset` under an expense heading is never the right start.
          type: fb.control<AccountType>(data.parentType ?? 'asset', Validators.required),
          parentId: fb.control(data.parentId ?? ''),
          isGroup: fb.control(false),
          description: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<AccountModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(AccountsApi).get(value);
      },
      /*
       * No `inject()` in here: unlike `form`, `load` and `submit`, `toForm` is
       * NOT called inside `runInInjectionContext`, so injecting would throw.
       *
       * The create branch therefore OMITS `parentId` — and `type` with it —
       * rather than sending `''` and `'asset'`. `patchValue` leaves absent keys
       * alone, which is what preserves the pre-selected parent AND the type it
       * dictates, both of which `form()` seeded when this was opened from a
       * heading's *Add sub-account*. Sending `'asset'` here would silently undo
       * the seed and re-create the mismatch it exists to prevent.
       */
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              type: row.type,
              parentId: row.parentId ? String(row.parentId) : '',
              isGroup: row.isGroup,
              description: row.description ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' },
              isGroup: false,
              description: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as unknown as AccountFormValue;
        const api = inject(AccountsApi);

        const body: AccountPayload = {
          code: v.code.trim().toUpperCase(),
          name: v.name,
          type: v.type,
          // `''` clears it; `null` would read as "leave unchanged".
          description: v.description?.trim() ?? '',
          isGroup: v.isGroup,
          isActive: v.isActive,
        };
        if (v.parentId) body.parentId = v.parentId;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.accounts.saved',
      embedded: true,
    }),
  ],
})
export class AccountFormModal {
  protected readonly types = ACCOUNT_TYPES;

  // Typed on the RESULT too, not `unknown`: the chart folds the saved row
  // into the tree it is already showing rather than reloading, so what this
  // modal closes with is part of its contract.
  protected readonly store = inject(FormStoreProvider) as FormStore<
    AccountRow | null,
    AccountRow
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<AccountModalData>(DIALOG_DATA).value === 'new';

  private readonly api = inject(AccountsApi);
  private readonly lang = inject(LangService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  private readonly tree = signal<AccountNode[]>([]);
  /** Read by the template when the type is inherited and shown, not asked. */
  protected readonly type = signal<AccountType>('asset');
  private readonly editingId = signal<ObjectId | null>(null);

  /** What <sa-select api="accounts"> last fetched, handed over by (get_value). */
  private readonly candidates = signal<AccountLookup[]>([]);
  /** The parent already on the record, kept nameable — see `pinStoredParent`. */
  private readonly pinnedParent = signal<ParentOption | null>(null);

  /**
   * Whether a parent is selected — which decides whether `type` is a QUESTION.
   *
   * `accountType` applies to the top level only; below it a child inherits its
   * parent's. So an account with a parent has no type to choose, and offering
   * the select there asks for a decision whose only wrong answers the server
   * refuses. What is worth showing instead is the accounting nature the branch
   * gives it — debit or credit — which is what an accountant reads anyway.
   */
  protected readonly typeInherited = signal(false);

  /** Derived from `type`, shown read-only — never a field of its own. */
  protected readonly normalBalance = computed(() => normalBalanceOf(this.type()));

  /**
   * Parents this account may legally take: same type, not itself, not one of
   * its own descendants.
   *
   * Groups and leaves are both offered — posting a child under an unused leaf
   * promotes it, which is the ordinary way a chart grows. A leaf that already
   * carries entries is refused server-side, which is the one case this list
   * cannot know about.
   *
   * The rows come from the SERVER, narrowed by whatever was typed. Two rules
   * it cannot apply are left here: it does not know which account is being
   * edited, so self and descendants are dropped after the fact — and the
   * lookup takes no `type`, so the scope is applied to what came back.
   */
  protected readonly parents = computed<ParentOption[]>(() => {
    const excluded = this.excludedIds();
    const type = this.type();
    const lang = this.lang.lang();

    const options = this.candidates()
      .filter((row) => row.type === type && !excluded.has(row._id))
      .map((row) => ({
        _id: row._id,
        // Non-breaking spaces: an option list is flat markup, so the indent has
        // to live in the label itself. `level` is the server's own depth, which
        // survives a search that returns a branch without its ancestors.
        label: `${INDENT.repeat(row.level)}${row.code} — ${localize(row.name, lang)}`,
        depth: row.level,
      }));

    // The stored parent goes first, whatever the search returned — see
    // `pinStoredParent`.
    const pinned = this.pinnedParent();
    if (pinned && !excluded.has(pinned._id) && !options.some((o) => o._id === pinned._id)) {
      return [pinned, ...options];
    }

    return options;
  });

  constructor() {
    /*
     * The whole chart, for ONE purpose: knowing what sits beneath the account
     * being edited, because an account may not be moved under its own
     * descendant. Nothing else needs it now, and a NEW account has no
     * descendants at all — so the common case no longer pulls the entire chart
     * down just to fill a dropdown.
     */
    if (!this.isNew) {
      this.api
        .tree()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((tree) => this.tree.set(tree));
    }

    // A value written by `toForm` — or by *Add sub-account* — has to be
    // nameable before anybody opens the dropdown, and it is also what decides
    // whether `type` is still a question.
    this.form
      .get('parentId')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        this.typeInherited.set(!!value);
        this.pinStoredParent();
      });

    // The type drives both the parent list and the read-only normal balance.
    // Changing it clears an incompatible parent instead of leaving a pair the
    // server would reject.
    this.form
      .get('type')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        const next = (value ?? 'asset') as AccountType;
        if (next !== this.type()) {
          this.type.set(next);
          const parent = this.form.get('parentId')!;
          if (parent.value) parent.setValue('');
        }
      });

    this.form
      .get('id')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.editingId.set((value as ObjectId | null) ?? null));

    // `toForm` runs before these subscriptions exist on an edit, so the initial
    // values are read once rather than waited for.
    this.type.set((this.form.get('type')!.value ?? 'asset') as AccountType);
    this.editingId.set((this.form.get('id')!.value as ObjectId | null) ?? null);
    this.typeInherited.set(!!this.form.get('parentId')!.value);

    /*
     * Closes with the SAVED ROW, not `true`.
     *
     * The chart page folds it straight into the tree on screen — reloading the
     * chart would collapse every branch the user had opened. A caller that only
     * wants to know whether anything happened still reads it as truthy.
     */
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((row) => this.dialogRef.close(row));
  }

  /**
   * The rows <sa-select> just fetched.
   *
   * The component owns the request —  plus ,
   * so the term is debounced, sent and cached by it — and hands the answer
   * over here, because two of the three rules a parent must satisfy are ones
   * the endpoint cannot apply.
   */
  protected onParentsFetched(rows: AccountLookup[] | null): void {
    this.candidates.set(rows ?? []);
    this.pinStoredParent();
  }

  /**
   * Makes sure the value the form already holds can be NAMED.
   *
   * The options are one server page narrowed by a search term, and neither is
   * obliged to contain the parent this account already has: an edit form would
   * then render a blank trigger over a perfectly good value, and saving would
   * quietly move the account to the root. Fetched once, by id, and only when
   * the page really does not carry it.
   */
  private pinStoredParent(): void {
    const id = String(this.form.get('parentId')?.value ?? '');
    if (!id) return this.pinnedParent.set(null);
    if (this.pinnedParent()?._id === id) return;
    if (this.candidates().some((row) => row._id === id)) return this.pinnedParent.set(null);

    this.api
      .get(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) =>
          this.pinnedParent.set({
            _id: row._id,
            label: `${row.code} — ${localize(row.name, this.lang.lang())}`,
            depth: row.level,
          }),
        // A parent that cannot be read is one the picker simply cannot name;
        // the control keeps its value and the save is unaffected.
        error: () => this.pinnedParent.set(null),
      });
  }

  /** The account being edited, and everything beneath it. */
  private excludedIds(): Set<ObjectId> {
    const id = this.editingId();
    if (!id) return new Set();

    const found = this.find(this.tree(), id);
    if (!found) return new Set([id]);

    const ids = new Set<ObjectId>([id]);
    const collect = (nodes: AccountNode[]): void => {
      for (const node of nodes) {
        ids.add(node._id);
        collect(node.children);
      }
    };
    collect(found.children);
    return ids;
  }

  private find(nodes: AccountNode[], id: ObjectId): AccountNode | null {
    for (const node of nodes) {
      if (node._id === id) return node;
      const hit = this.find(node.children, id);
      if (hit) return hit;
    }
    return null;
  }

}
