import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { LocalizedPipe } from '@space/core-translate';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import {
  Badge,
  Btn,
  Option,
  SaControl,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import {
  DataTable,
  DateRangeFilter,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { JournalEntriesApi } from '../data-access/accounting.api';
import {
  JournalEntryRow,
  canReverseByHand,
  entryDifference,
  isEditable,
} from '../data-access/accounting.models';
import { JournalEntryFormModal } from './journal-entry-form-modal';
import { JournalEntryModal } from './journal-entry-modal';
import { ReverseEntryModal } from './reverse-entry-modal';

/**
 * The journal register (`/accounting/journal-entries`) — every entry in the
 * books, newest first.
 *
 * ## The row actions are gated by state, not only by permission
 *
 * A posted entry is immutable: the server refuses `PATCH` and `DELETE` on
 * anything but a draft, so the edit and delete buttons appear on drafts only.
 * The correction for a posted entry is *Reverse*, which appears only on posted
 * ones — a draft needs no reversal, it needs deleting, and an already-reversed
 * entry cannot be reversed twice.
 *
 * That is not cosmetic. Offering an edit button that always 422s teaches the
 * user that the app is broken rather than that the books are immutable.
 *
 * ## `post` is its own permission
 *
 * A bookkeeper can hold `create` and `update` without `post`. When the code is
 * absent the button is not rendered — the endpoint would 403, but the button
 * should never have been there.
 *
 * ## An unbalanced draft is shown, not hidden
 *
 * The difference column carries a red figure when debits and credits disagree,
 * because saving a half-finished entry is allowed and posting it is not. That
 * column is how somebody finds the one draft that will not post.
 */
@Component({
  selector: 'app-journal-entries-page',
  templateUrl: './journal-entries-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LocalizedPipe,
    TranslocoDirective,
    RouterLink,
    DatePipe,
    DecimalPipe,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    SaControl,
    Select,
    Option,
    DateRangeFilter,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<JournalEntryRow>({
      fetch: (query) => inject(JournalEntriesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'date', labelKey: 'factory.journal.fields.date' },
        { key: 'description', labelKey: 'factory.journal.fields.description' },
        { key: 'reference', labelKey: 'factory.journal.fields.reference', hideable: true },
        { key: 'period', labelKey: 'factory.journal.fields.period', hideable: true },
        { key: 'totalDebit', labelKey: 'factory.journal.fields.amount' },
        { key: 'difference', labelKey: 'factory.journal.fields.difference', hideable: true },
        { key: 'entryStatus', labelKey: 'factory.journal.fields.entryStatus' },
        { key: 'source', labelKey: 'factory.journal.fields.source', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      // Matches code, description, reference and notes server-side.
      search: { placeholder: 'factory.journal.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['entryStatus', 'source', 'period', 'date'],
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.journal.emptyTitle',
          descriptionKey: 'factory.journal.emptyHint',
          actions: [
            {
              labelKey: 'factory.journal.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.journalEntriesCreate,
              run: () => inject(ModalRouteService).openParam('entry', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.journal.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class JournalEntriesPage {
  protected readonly PERM = PERM;
  protected readonly difference = entryDifference;
  protected readonly editable = isEditable;
  /** Posted and typed by a person — see `canReverseByHand`. */
  protected readonly reversibleByHand = canReverseByHand;

  private readonly api = inject(JournalEntriesApi);
  private readonly store = injectDataTable<JournalEntryRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable editor: `?entry=new` or `?entry=<id>`. Drafts only. */
  protected readonly entryRoute = injectModalHost().bind({
    param: 'entry',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        JournalEntryFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /**
   * The voucher view, for a posted entry — read-only, with each line's account
   * resolved. Its own modal rather than the editor in a disabled state: a
   * voucher is a document to read and print, not a form nobody may touch.
   */
  protected view(row: JournalEntryRow): void {
    const ref = this.modalService.open(
      JournalEntryModal,
      { data: { id: row._id } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((changed) => {
      if (changed) this.store.revalidate();
    });
  }

  /** A draft opens in the editor; anything else opens as a voucher. */
  protected openRow(row: JournalEntryRow): void {
    if (isEditable(row)) this.entryRoute.open(row._id);
    else this.view(row);
  }

  /**
   * Commit the entry to the books.
   *
   * The confirmation says what posting means, because it is the one action here
   * with no undo other than a reversal — and the reversal leaves both rows in
   * the books forever, which is the honest outcome but not a quiet one.
   */
  protected post(row: JournalEntryRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.journal.postTitle',
        messageKey: 'factory.journal.postMessage',
        color: 'success',
        confirmKey: 'factory.journal.post',
        action: () =>
          this.api
            .post(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.journal.posted', {
            code: row.code,
          }),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /** Reverse a posted entry. Two rows change, so the whole list is refetched. */
  protected reverse(row: JournalEntryRow): void {
    const ref = this.modalService.open(
      ReverseEntryModal,
      { data: { entry: row } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((done) => {
      if (done) this.store.revalidate();
    });
  }

  protected remove(row: JournalEntryRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.journal.deleteTitle',
        messageKey: 'factory.journal.deleteMessage',
        color: 'error',
        action: () =>
          this.api
            .remove(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.journal.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
