import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { firstValueFrom, tap } from 'rxjs';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Alert, Badge, Btn, Option, Select, ToastService } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { ReleaseNotesApi } from './data-access/release-notes.api';
import { ReleaseNoteAudience, ReleaseNoteRow } from './data-access/release-notes.models';
import { ReleaseNoteFormModal } from './release-note-form-modal';

/**
 * Release notes (`/release-notes`) — "what's new in this update", for every
 * laboratory. See `apps/admin/src/modules/release-notes/FRONTEND.md`.
 *
 * Writing and publishing are two steps on purpose. A note is saved as a draft
 * and can be reworded freely; *Publish* is the moment it reaches every
 * laboratory — a row in each user's bell and a window that opens once on their
 * next visit — and it cannot be taken back, so it asks first and says who it
 * will reach.
 */
@Component({
  selector: 'app-release-notes-page',
  templateUrl: './release-notes-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    Badge,
    Alert,
    HasPermDirective,
    LocalizedPipe,
    DatePipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ReleaseNoteRow>({
      fetch: (query) => inject(ReleaseNotesApi).list(query),
      headerKeys: [
        { key: 'title', labelKey: 'portal.releaseNotes.fields.title', fixed: true },
        { key: 'items', labelKey: 'portal.releaseNotes.fields.items' },
        { key: 'state', labelKey: 'portal.releaseNotes.fields.state' },
        { key: 'publishedAt', labelKey: 'portal.releaseNotes.fields.publishedAt' },
        { key: 'reach', labelKey: 'portal.releaseNotes.fields.reach', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'portal.releaseNotes.searchPlaceholder' },
      filter: { active: true, columns: ['state'] },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.releaseNotes.emptyTitle',
          descriptionKey: 'portal.releaseNotes.emptyHint',
          actions: [
            {
              labelKey: 'portal.releaseNotes.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.releaseNotesCreate,
              run: () => inject(ModalService).open(ReleaseNoteFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: { titleKey: 'portal.releaseNotes.noMatch', badgeKey: 'common.filtered', badgeTone: 'neutral' },
      },
    }),
  ],
})
export class ReleaseNotesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(ReleaseNotesApi);
  private readonly store = injectDataTable<ReleaseNoteRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Who a publish would reach now — said before anyone presses it. */
  protected readonly audience = signal<ReleaseNoteAudience | null>(null);

  /** Deep-linkable create/edit modal: `?note=new` or `?note=<id>`. */
  protected readonly noteRoute = injectModalHost().bind({
    param: 'note',
    open: (value: unknown) => {
      const ref = this.modalService.open(ReleaseNoteFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  constructor() {
    this.api
      .audience()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (audience) => this.audience.set(audience), error: () => this.audience.set(null) });
  }

  /**
   * Out to every laboratory, once. The confirm owns the wait (it closes when
   * the bells are filled) and keeps a refusal on screen beside its button.
   */
  protected publish(row: ReleaseNoteRow): void {
    if (row.state !== 'draft') return;
    void this.confirm
      .ask({
        titleKey: 'portal.releaseNotes.publishTitle',
        messageKey: row.items?.length ? 'portal.releaseNotes.publishMessage' : 'portal.releaseNotes.publishEmpty',
        confirmKey: 'portal.releaseNotes.publish',
        color: 'primary',
        icon: 'bell',
        action: () =>
          firstValueFrom(
            this.api.publish(row._id).pipe(
              tap((sent) =>
                this.toaster.show({
                  icon: 'bell',
                  type: 'success',
                  message: this.transloco.translate('portal.releaseNotes.published', {
                    users: sent.users,
                    customers: sent.customers,
                  }),
                }),
              ),
            ),
          ),
      })
      .then((ok) => {
        if (ok) this.store.revalidate();
      });
  }

  /** Soft delete. A published note also leaves every laboratory's Updates page. */
  protected remove(row: ReleaseNoteRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.releaseNotes.deleteTitle',
        messageKey: row.state === 'published' ? 'portal.releaseNotes.deletePublished' : 'portal.releaseNotes.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({ icon: 'delete', message: this.transloco.translate('portal.releaseNotes.deleted'), type: 'error' });
        this.store.revalidate();
      });
  }
}
