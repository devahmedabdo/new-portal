import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, ToastService } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';
import { forkJoin } from 'rxjs';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { ReportTemplatesApi } from '../data-access/reports.api';
import { ReportTemplateRow, templateTests } from '../data-access/reports.models';
import { ReportLibraryModal } from './report-library-modal';

/** How many linked tests a row names before it says "+n". */
const NAMED_TESTS = 3;

/**
 * Report templates (`/report-templates`) — API guide section 5.8.
 *
 * A template is how the results of a printed report look. One is the default; a
 * test bound to a template prints with it instead. Each row names the tests it
 * prints, and opens the designer (`/report-templates/:id`).
 *
 * Beside the list: the lab's letterhead — the header and footer every template
 * shares — and the platform's library of ready designs to import from.
 */
@Component({
  selector: 'app-report-templates-page',
  templateUrl: './report-templates-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    Btn,
    Badge,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ReportTemplateRow>({
      fetch: (query) => inject(ReportTemplatesApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'lis.reportTemplates.fields.name', fixed: true },
        { key: 'isDefault', labelKey: 'lis.reportTemplates.fields.isDefault' },
        { key: 'tests', labelKey: 'lis.reportTemplates.fields.tests', hideable: true },
        { key: 'status', labelKey: 'common.status' },
        { key: 'actions', labelKey: 'common.actions' },
      ],

      limiter: true,
      search: { placeholder: 'lis.reportTemplates.searchPlaceholder' },

      // Soft delete: the design comes back from «deleted records», and a test it
      // printed meanwhile prints with the default. Never the default itself —
      // every test without a design of its own prints with it; another is made
      // the default first.
      bulkActions: {
        actions: [
          {
            id: 'delete',
            labelKey: 'common.delete',
            icon: 'delete',
            danger: true,
            perm: PERM.reportTemplatesDelete,
          },
        ],
        trackBy: (row) => row._id,
        onAction: (_action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = inject(ReportTemplatesApi);
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<ReportTemplateRow>();

          const deletable = rows.filter((row) => !row.isDefault);
          if (!deletable.length) {
            toaster.show({
              icon: 'circle-warning',
              message: transloco.translate('lis.reportTemplates.defaultNotDeleted'),
              type: 'warning',
            });
            return;
          }

          void confirm
            .ask({
              titleKey: 'lis.reportTemplates.deleteTitle',
              messageKey:
                deletable.length < rows.length
                  ? 'lis.reportTemplates.deleteMessageKeepsDefault'
                  : 'lis.reportTemplates.deleteMessage',
              color: 'error',
              confirmKey: 'common.delete',
              action: () => forkJoin(deletable.map((row) => api.remove(row._id))),
            })
            .then((ok) => {
              if (!ok) return;
              host.selection.set([]);
              toaster.show({
                icon: 'delete',
                message: transloco.translate('lis.reportTemplates.deleted'),
                type: 'error',
                header: transloco.translate('common.deleted'),
              });
              store.revalidate();
            });
        },
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.reportTemplates.emptyTitle',
          descriptionKey: 'lis.reportTemplates.emptyHint',
          actions: [
            {
              labelKey: 'lis.reportTemplates.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.reportTemplatesCreate,
              run: () => void inject(Router).navigate(['/report-templates', 'new']),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.reportTemplates.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ReportTemplatesPage {
  protected readonly PERM = PERM;
  protected readonly NAMED_TESTS = NAMED_TESTS;
  protected readonly testsOf = templateTests;

  private readonly api = inject(ReportTemplatesApi);
  private readonly store = injectDataTable<ReportTemplateRow>();
  private readonly modals = inject(ModalService);
  private readonly router = inject(Router);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected open(row: ReportTemplateRow): void {
    void this.router.navigate(['/report-templates', row._id]);
  }

  /** A ready design from the platform, made into a template of this lab — opened in the designer. */
  protected openLibrary(): void {
    this.modals
      .open(ReportLibraryModal, {}, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((created) => {
        const row = created as ReportTemplateRow | null | undefined;
        if (!row?._id) return;
        this.store.revalidate();
        void this.router.navigate(['/report-templates', row._id]);
      });
  }

  /** Make this the template every unbound test prints with. */
  protected setDefault(row: ReportTemplateRow, event: Event): void {
    event.stopPropagation();
    if (row.isDefault) return;

    this.api
      .setDefault(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          message: this.transloco.translate('lis.reportTemplates.defaultSet'),
          icon: 'circle-check',
          type: 'success',
        });
        // The previous default lost its flag too — refetch, not a local patch.
        this.store.revalidate();
      });
  }
}
