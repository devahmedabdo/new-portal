import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { injectModalHost, ModalService, provideModal } from '@space-ui/modal';
import { Badge, Breadcrumb, Btn, Option, PageTitle, provideBreadcrumb, Select } from '@space-ui/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, provideDataTable, Toolbar } from '@space-ui-entity';

import { SAMPLE_TYPES } from '../../core/models/lis.enums';
import { PERM } from '../../core/permissions/perm-keys';
import { MoneyPipe } from '../../shared/money/money.pipe';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { TestDefinitionsApi } from './data-access/test-catalog.api';
import { TestDefinitionRow } from './data-access/test-catalog.models';
import { TestFormModal } from './test-form-modal';

/**
 * Test definitions (`/test-definitions`) — API guide section 5.3.
 *
 * A definition is the catalogue entry ("CBC"); its parameters and their
 * reference ranges are edited inside the modal, because they are what flag
 * every result the lab produces.
 */
@Component({
  selector: 'app-tests-page',
  templateUrl: './tests-page.html',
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
    MoneyPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([{ labelKey: 'lis.tests.title', link: ['/test-definitions'] }]),
    provideDataTable<TestDefinitionRow>({
      fetch: (query) => inject(TestDefinitionsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.tests.fields.code', fixed: true },
        { key: 'name', labelKey: 'lis.tests.fields.name' },
        { key: 'sampleType', labelKey: 'lis.tests.fields.sampleType', hideable: true },
        { key: 'turnaroundTime', labelKey: 'lis.tests.fields.turnaround', hideable: true },
        { key: 'defaultPrice', labelKey: 'lis.tests.fields.defaultPrice' },
        { key: 'status', labelKey: 'common.status' },
      ],

      limiter: true,
      search: { placeholder: 'lis.tests.searchPlaceholder' },
      filter: { active: true, columns: ['category', 'sampleType', 'status'] },
      export: { path: TestDefinitionsApi.PATH, title: 'lis.tests.title' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.tests.emptyTitle',
          descriptionKey: 'lis.tests.emptyHint',
          actions: [
            {
              labelKey: 'lis.tests.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.testDefinitionsCreate,
              run: () =>
                inject(ModalService).open(TestFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.tests.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TestsPage {
  protected readonly PERM = PERM;
  protected readonly sampleTypes = SAMPLE_TYPES;

  private readonly modalService = inject(ModalService);

  protected readonly testRoute = injectModalHost().bind({
    param: 'test',
    open: (value: unknown) =>
      this.modalService.open(TestFormModal, { data: { value } }, 'top'),
  });
}
