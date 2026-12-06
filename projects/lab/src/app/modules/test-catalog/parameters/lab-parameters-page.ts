import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { catchError, forkJoin, map, of } from 'rxjs';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
  refreshOnClose,
} from '@space/ui-entity';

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

      // Soft delete, back from «deleted records» as the same record. The server
      // refuses a parameter an analysis still measures (`parameterInUse`), so
      // the ticked rows are checked first and only the free ones are deleted:
      // twenty ticked with five in use delete fifteen, rather than the first
      // refusal stopping the rest and a toast per row.
      bulkActions: {
        actions: [
          {
            id: 'delete',
            labelKey: 'common.delete',
            icon: 'delete',
            danger: true,
            perm: PERM.labParametersDelete,
          },
        ],
        trackBy: (row) => row._id,
        onAction: (_action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = inject(LabParametersApi);
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<LabParameterRow>();

          forkJoin(
            rows.map((row) =>
              api.usage(row._id).pipe(
                map((usage) => ({ row, used: usage.total > 0 })),
                // Unknown: let the DELETE ask, and the dialog show its answer.
                catchError(() => of({ row, used: false })),
              ),
            ),
          ).subscribe((checked) => {
            const free = checked.filter((one) => !one.used).map((one) => one.row);
            const kept = checked.filter((one) => one.used).map((one) => one.row.code).join('، ');
            if (!free.length) {
              toaster.show({
                icon: 'circle-warning',
                message: transloco.translate('lis.parameters.allInUse', { codes: kept }),
                type: 'warning',
              });
              return;
            }

            void confirm
              .ask({
                titleKey: 'lis.parameters.deleteTitle',
                messageKey: kept ? 'lis.parameters.deleteMessageKeepsUsed' : 'lis.parameters.deleteMessage',
                color: 'error',
                confirmKey: 'common.delete',
                action: () => forkJoin(free.map((row) => api.remove(row._id))),
              })
              .then((ok) => {
                if (!ok) return;
                host.selection.set([]);
                toaster.show({
                  icon: 'delete',
                  message: transloco.translate('lis.parameters.deleted'),
                  type: 'error',
                  header: transloco.translate('common.deleted'),
                });
                if (kept) {
                  toaster.show({
                    icon: 'circle-warning',
                    message: transloco.translate('lis.parameters.keptInUse', { codes: kept }),
                    type: 'warning',
                  });
                }
                store.revalidate();
              });
          });
        },
      },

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
