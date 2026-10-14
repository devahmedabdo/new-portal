import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Option, Select } from '@space/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, provideDataTable, Toolbar, refreshOnClose } from '@space/ui-entity';

import { VALUE_TYPES } from '../../../core/models/lis.enums';
import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { LabParametersApi } from '../data-access/test-catalog.api';
import { INPUT_TYPES, LabParameterRow } from '../data-access/test-catalog.models';
import { LabParameterFormModal } from './lab-parameter-form-modal';

/**
 * The laboratory's parameter catalogue (`/lab-parameters`).
 *
 * Every measurable thing, defined once: Haemoglobin's unit, how it is typed,
 * its pick-list, its formula and its reference intervals. Analyses then pick
 * from this list. The "needs review" badge is the catalogue migration's work
 * queue — rows it could not decide about on its own and deliberately did not
 * guess at.
 */
@Component({
  selector: 'app-lab-parameters-page',
  templateUrl: './lab-parameters-page.html',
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
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<LabParameterRow>({
      fetch: (query) => inject(LabParametersApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.parameters.fields.code', fixed: true },
        { key: 'name', labelKey: 'lis.parameters.fields.name' },
        { key: 'unit', labelKey: 'lis.parameters.fields.unit', hideable: true },
        { key: 'inputType', labelKey: 'lis.parameters.fields.inputType', hideable: true },
        { key: 'references', labelKey: 'lis.parameters.fields.references', hideable: true },
        { key: 'status', labelKey: 'common.status' },
      ],

      limiter: true,
      search: { placeholder: 'lis.parameters.searchPlaceholder' },
      filter: { active: true, columns: ['valueType', 'inputType', 'status'] },
      export: { path: LabParametersApi.PATH, title: 'lis.parameters.title' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.parameters.emptyTitle',
          descriptionKey: 'lis.parameters.emptyHint',
          actions: [
            {
              labelKey: 'lis.parameters.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.labParametersCreate,
              run: () =>
                inject(ModalService).open(LabParameterFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.parameters.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class LabParametersPage {
  protected readonly PERM = PERM;
  protected readonly valueTypes = VALUE_TYPES;
  protected readonly inputTypes = INPUT_TYPES;

  private readonly modalService = inject(ModalService);

  protected readonly parameterRoute = injectModalHost().bind({
    param: 'parameter',
    open: (value: unknown) =>
      refreshOnClose(this.modalService.open(LabParameterFormModal, { data: { value } }, 'top')),
  });
}
