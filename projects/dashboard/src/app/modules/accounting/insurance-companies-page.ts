import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { injectModalHost, ModalService, provideModal } from '@space-ui/modal';
import { Badge, Breadcrumb, Btn, Option, PageTitle, provideBreadcrumb, Select } from '@space-ui/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, provideDataTable, Toolbar } from '@space-ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { InsuranceCompaniesApi } from './data-access/accounting.api';
import { InsuranceCompanyRow } from './data-access/accounting.models';
import { InsuranceCompanyFormModal } from './insurance-company-form-modal';

/**
 * Insurance companies (`/insurance/companies`) — API guide section 6.3.
 *
 * Coverage is applied when a visit is created, so a changed rate only affects
 * visits created afterwards — existing invoices keep the coverage they were
 * issued with.
 */
@Component({
  selector: 'app-insurance-companies-page',
  templateUrl: './insurance-companies-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Breadcrumb,
    PageTitle,
    Select,
    Option,
    Btn,
    Badge,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([
      { labelKey: 'lis.insurance.title', link: ['/insurance/companies'] },
    ]),
    provideDataTable<InsuranceCompanyRow>({
      fetch: (query) => inject(InsuranceCompaniesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.insurance.fields.code', fixed: true },
        { key: 'name', labelKey: 'lis.insurance.fields.name' },
        { key: 'coverage', labelKey: 'lis.insurance.fields.coverage' },
        { key: 'status', labelKey: 'common.status' },
      ],

      limiter: true,
      search: { placeholder: 'lis.insurance.searchPlaceholder' },
      filter: { active: true, columns: ['coverageType', 'status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.insurance.emptyTitle',
          descriptionKey: 'lis.insurance.emptyHint',
          actions: [
            {
              labelKey: 'lis.insurance.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.insuranceCreate,
              run: () =>
                inject(ModalService).open(
                  InsuranceCompanyFormModal,
                  { data: { value: 'new' } },
                  'top',
                ),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.insurance.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class InsuranceCompaniesPage {
  protected readonly PERM = PERM;

  private readonly modalService = inject(ModalService);

  protected readonly companyRoute = injectModalHost().bind({
    param: 'company',
    open: (value: unknown) =>
      this.modalService.open(InsuranceCompanyFormModal, { data: { value } }, 'top'),
  });
}
