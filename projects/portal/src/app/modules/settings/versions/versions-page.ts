import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { ModalService, provideModal } from '@space-ui/modal';
import { Btn } from '@space-ui/ui';
import { DataTable, Toolbar, injectDataTable, provideDataTable } from '@space-ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { AppVersionsApi } from '../data-access/settings.api';
import { AppVersionRow } from '../data-access/settings.models';
import { VersionFormModal } from './version-form-modal';
import { VersionChangesModal } from './version-changes-modal';
import { VersionPin } from './version-pin';

/**
 * Settings › App versions (`/settings/versions`).
 *
 * One row per client application, each carrying the release currently pushed
 * to it. There is no create or delete: the applications themselves are fixed
 * and only their published version changes.
 */
@Component({
  selector: 'app-versions-page',
  templateUrl: './versions-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, Toolbar, DataTable, Btn, HasPermDirective, VersionPin],
  providers: [
    ...provideModal(),
    provideDataTable<AppVersionRow>({
      fetch: () => inject(AppVersionsApi).list(),
      headerKeys: [
        { key: 'name', labelKey: 'hd.settings.versions.fields.app', fixed: true },
        { key: 'version', labelKey: 'hd.settings.versions.fields.version' },
        { key: 'content', labelKey: 'hd.settings.versions.fields.changes' },
        { key: 'mustAt', labelKey: 'hd.settings.versions.fields.mustAt' },
        { key: 'updatedAt', labelKey: 'hd.settings.versions.fields.lastUpdate' },
        { key: 'actions', labelKey: 'common.actions' },
      ],
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'hd.settings.versions.emptyTitle',
          descriptionKey: 'hd.settings.versions.emptyHint',
        },
      },
    }),
  ],
})
export class VersionsPage {
  protected readonly PERM = PERM;

  private readonly modals = inject(ModalService);
  private readonly store = injectDataTable<AppVersionRow>();
  private readonly destroyRef = inject(DestroyRef);

  /**
   * The note the current version shipped with.
   *
   * `changes` is the whole history — the API appends and never prunes — so the
   * last entry is the current one. Markup carrying no text is common (an
   * editor opened and saved) and reads as no note at all.
   */
  protected latestNote(row: AppVersionRow): string {
    const content = row.changes?.[row.changes.length - 1]?.content ?? '';
    return hasText(content) ? content : '';
  }

  protected changeCount(row: AppVersionRow): number {
    return row.changes?.length ?? 0;
  }

  /** The full changelog, which is far too long to sit in a table cell. */
  protected history(row: AppVersionRow): void {
    this.modals.open(VersionChangesModal, { data: { row } }, 'top');
  }

  protected edit(row: AppVersionRow): void {
    this.modals
      .open(VersionFormModal, { data: { value: row } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
  }
}

/** Whether editor markup carries anything a reader would see. */
function hasText(html: string): boolean {
  return !!html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim();
}
