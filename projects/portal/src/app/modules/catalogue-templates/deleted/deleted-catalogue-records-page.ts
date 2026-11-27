import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, Type } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService } from '@space/ui-modal';
import { Btn, ToastService, TooltipDirective } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';
import { forkJoin, map } from 'rxjs';

import { SoftDeletable } from '../../../core/models/admin.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { AdminResource } from '../../../core/services/admin-resource';
import { TemplateCategoriesApi, TemplateProfilesApi } from '../data-access/catalogue-templates.api';
import { TemplateLetterheadsApi } from '../data-access/letterheads.api';
import { TemplateReportDesignsApi } from '../data-access/report-designs.api';

/** The catalogue collections whose deleted rows this screen lists — `data.deletedKind` on its route. */
export type DeletedCatalogueKind = 'categories' | 'profiles' | 'letterheads' | 'reportDesigns';

const APIS: Record<DeletedCatalogueKind, Type<AdminResource<DeletedRow, unknown>>> = {
  categories: TemplateCategoriesApi,
  profiles: TemplateProfilesApi,
  letterheads: TemplateLetterheadsApi,
  reportDesigns: TemplateReportDesignsApi,
};

/** What every one of them has: a name (one string, or a language pair) and a code. */
export interface DeletedRow extends SoftDeletable {
  _id: string;
  name: string | { ar: string; en: string };
  code: string;
}

function kindOf(): DeletedCatalogueKind {
  return inject(ActivatedRoute).snapshot.data['deletedKind'] as DeletedCatalogueKind;
}

function apiOf(): AdminResource<DeletedRow, unknown> {
  return inject(APIS[kindOf()]);
}

/**
 * The restore queue of a catalogue collection — categories, reference
 * profiles, letterheads, report designs (`/catalogue/<collection>/deleted`):
 * put a row back, or delete it for good.
 *
 * One screen for the four, chosen by the route: they share the shape that
 * matters here (a name, a code, when it was deleted) and the same two
 * actions. Analyses keep their own screen, which also shows the sample type.
 * A delete for good is refused, as the delete was, while something still
 * uses the row — a profile an interval names, a category an analysis is
 * filed under, a letterhead a design points at. The server says which.
 */
@Component({
  selector: 'app-deleted-catalogue-records-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Toolbar, DataTable, Btn, TooltipDirective, HasPermDirective, LocalizedPipe, DatePipe],
  template: `
    <ng-container *transloco="let t">
      <app-data-table [stickyHeader]="true">
        <app-toolbar></app-toolbar>

        <ng-template #rowTpl let-row>
          <td class="px-4 py-3 text-ink" data-deleted-row>{{ row.name | localized }}</td>
          <td class="px-4 py-3 font-mono text-xs text-ink-secondary">{{ row.code }}</td>
          <td class="px-4 py-3 text-ink-secondary">{{ row.deletedAt ? (row.deletedAt | date: 'short') : '—' }}</td>
          <td class="flex flex-wrap gap-1 px-4 py-3">
            <sa-btn *appHasPerm="PERM.catalogueHardDelete" variant="" color="error" icon="delete"
              [saTooltip]="t('common.deleteForever')" (clicked)="purge(row)" data-purge>
              {{ t('common.deleteForever') }}
            </sa-btn>
            <sa-btn *appHasPerm="PERM.catalogueRestore" variant="" color="success" icon="reload"
              [saTooltip]="t('common.restore')" (clicked)="restore(row)" data-restore>
              {{ t('common.restore') }}
            </sa-btn>
          </td>
        </ng-template>
      </app-data-table>
    </ng-container>
  `,
  providers: [
    provideDataTable<DeletedRow>({
      fetch: (query) =>
        apiOf()
          .deleted(query)
          .pipe(map((page) => ({ ...page, items: page.items.filter((row) => row.status === 'deleted') }))),

      headerKeys: [
        { key: 'name', labelKey: 'portal.catalogue.fields.name', fixed: true },
        { key: 'code', labelKey: 'portal.catalogue.fields.code' },
        { key: 'deletedAt', labelKey: 'portal.catalogue.deleted.deletedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.catalogue.deleted.searchPlaceholder' },

      bulkActions: {
        actions: [
          { id: 'restore', labelKey: 'common.restore', icon: 'reload', perm: PERM.catalogueRestore },
          { id: 'purge', labelKey: 'common.deleteForever', icon: 'delete', danger: true, perm: PERM.catalogueHardDelete },
        ],
        trackBy: (row) => row._id,
        onAction: (action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = apiOf();
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<DeletedRow>();
          const purging = action.id === 'purge';

          void confirm
            .ask({
              titleKey: purging ? 'portal.catalogue.deleted.purgeTitle' : 'portal.catalogue.deleted.restoreTitle',
              messageKey: purging ? 'portal.catalogue.deleted.purgeMessage' : 'portal.catalogue.deleted.restoreMessage',
              color: purging ? 'error' : 'success',
              confirmKey: purging ? 'common.deleteForever' : 'common.restore',
              // No bulk endpoint — one call per row, joined so the dialog waits
              // on all of them and stays open on the one that refused.
              action: () => forkJoin(rows.map((row) => (purging ? api.hardDelete(row._id) : api.restore(row._id)))),
            })
            .then((ok) => {
              if (!ok) return;
              host.selection.set([]);
              toaster.show({
                icon: purging ? 'delete' : 'reload',
                message: transloco.translate(purging ? 'portal.catalogue.deleted.purged' : 'portal.catalogue.deleted.restored'),
                type: purging ? 'error' : 'success',
              });
              store.revalidate();
            });
        },
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.catalogue.deleted.noneTitle',
          descriptionKey: 'portal.catalogue.deleted.noneHint',
        },
        filtered: {
          titleKey: 'portal.catalogue.deleted.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DeletedCatalogueRecordsPage {
  protected readonly PERM = PERM;

  private readonly api = apiOf();
  private readonly store = injectDataTable<DeletedRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  /** Gone for good — the only way a row leaves the queue, and the code it holds is freed. */
  protected purge(row: DeletedRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.catalogue.deleted.purgeTitle',
        messageKey: 'portal.catalogue.deleted.purgeMessage',
        color: 'error',
        confirmKey: 'common.deleteForever',
        action: () => this.api.hardDelete(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({ icon: 'delete', message: this.transloco.translate('portal.catalogue.deleted.purged'), type: 'error' });
        this.store.revalidate();
      });
  }

  protected restore(row: DeletedRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.catalogue.deleted.restoreTitle',
        messageKey: 'portal.catalogue.deleted.restoreMessage',
        color: 'success',
        confirmKey: 'common.restore',
        action: () => this.api.restore(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({ icon: 'reload', message: this.transloco.translate('portal.catalogue.deleted.restored'), type: 'success' });
        this.store.revalidate();
      });
  }
}
