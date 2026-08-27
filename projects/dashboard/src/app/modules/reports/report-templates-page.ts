import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { injectModalHost, ModalService, provideModal } from '@space-ui/modal';
import { Badge, Breadcrumb, Btn, PageTitle, provideBreadcrumb, ToastService } from '@space-ui/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space-ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { ReportTemplatesApi } from './data-access/reports.api';
import { ReportTemplateRow } from './data-access/reports.models';
import { ReportTemplateFormModal } from './report-template-form-modal';

/**
 * Report templates (`/report-templates`) — API guide section 5.8.
 *
 * A template controls how a printed result report looks. One is the default;
 * a template can also be bound to specific tests, which then use it instead.
 */
@Component({
  selector: 'app-report-templates-page',
  templateUrl: './report-templates-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    Breadcrumb,
    PageTitle,
    Btn,
    Badge,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([
      { labelKey: 'lis.reportTemplates.title', link: ['/report-templates'] },
    ]),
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
              run: () =>
                inject(ModalService).open(
                  ReportTemplateFormModal,
                  { data: { value: 'new' } },
                  'top',
                ),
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

  private readonly api = inject(ReportTemplatesApi);
  private readonly store = injectDataTable<ReportTemplateRow>();
  private readonly modalService = inject(ModalService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly templateRoute = injectModalHost().bind({
    param: 'template',
    open: (value: unknown) =>
      this.modalService.open(ReportTemplateFormModal, { data: { value } }, 'top'),
  });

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
        this.store.revalidate();
      });
  }
}
