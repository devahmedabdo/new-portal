import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { map } from 'rxjs';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Alert, Btn, TooltipDirective } from '@space/ui';
import { DataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { injectRestoreAction } from '../../../shared/deleted-records/restore-action';
import { EmployeeDocumentsApi } from '../data-access/hr.api';
import { EmployeeDocumentRow } from '../data-access/hr.models';

/**
 * The restore queue for employee documents.
 *
 * Its own screen because a document has a code but no name — what identifies one
 * is the employee and the kind of paper.
 *
 * Note what restoring does NOT bring back: deleting the record deleted its
 * stored file, so a restored document comes back as a record with its number and
 * dates intact and no scan attached. The screen says so rather than letting
 * somebody discover it.
 */
@Component({
  selector: 'app-deleted-documents-page',
  templateUrl: './deleted-documents-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    Btn,
    Alert,
    TooltipDirective,
    HasPermDirective,
  ],
  providers: [
    provideDataTable<EmployeeDocumentRow>({
      fetch: (query) =>
        inject(EmployeeDocumentsApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'employee', labelKey: 'factory.hr.fields.employee' },
        { key: 'documentType', labelKey: 'factory.documents.fields.type' },
        { key: 'documentNumber', labelKey: 'factory.documents.fields.number' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.deleted.search' },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.deleted.emptyTitle',
          descriptionKey: 'factory.deleted.emptyHint',
        },
        filtered: {
          titleKey: 'factory.deleted.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DeletedDocumentsPage {
  protected readonly PERM = PERM;

  protected readonly restore = injectRestoreAction<EmployeeDocumentRow>({
    api: EmployeeDocumentsApi,
    messageKey: 'factory.documents.restoreMessage',
    restoredToastKey: 'factory.documents.restored',
  });
}
