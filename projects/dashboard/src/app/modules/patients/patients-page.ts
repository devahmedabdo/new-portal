import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space-ui/modal';
import { Breadcrumb, Btn, Option, PageTitle, provideBreadcrumb, Select, ToastService } from '@space-ui/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, injectDataTable, provideDataTable, Toolbar } from '@space-ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { PatientsApi } from './data-access/patients.api';
import { PatientRow, patientAge } from './data-access/patients.models';
import { PatientFormModal } from './patient-form-modal';

/**
 * Patients (`/patients`) — the registration desk's list.
 *
 * Search hits `name.ar`, `name.en`, `code` and `phone` server-side, so the
 * toolbar box is the only lookup the desk needs. Deletes are soft: a removed
 * patient is hidden from this list and restorable from `/patients/deleted`.
 */
@Component({
  selector: 'app-patients-page',
  templateUrl: './patients-page.html',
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
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([{ labelKey: 'lis.patients.title', link: ['/patients'] }]),
    provideDataTable<PatientRow>({
      fetch: (query) => inject(PatientsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.patients.fields.code', fixed: true },
        { key: 'name', labelKey: 'lis.patients.fields.name' },
        { key: 'gender', labelKey: 'lis.patients.fields.gender', hideable: true },
        { key: 'age', labelKey: 'lis.patients.fields.age', hideable: true },
        { key: 'phone', labelKey: 'lis.patients.fields.phone' },
        { key: 'status', labelKey: 'common.status' },
      ],

      limiter: true,
      search: { placeholder: 'lis.patients.searchPlaceholder' },
      filter: { active: true, columns: ['gender', 'bloodGroup', 'status'] },
      export: { path: PatientsApi.PATH, title: 'lis.patients.title' },

      bulkActions: {
        actions: [
          {
            id: 'delete',
            labelKey: 'common.delete',
            icon: 'delete',
            danger: true,
            perm: PERM.patientsDelete,
          },
        ],
        trackBy: (row) => row._id,
        onAction: (_action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = inject(PatientsApi);
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<PatientRow>();
                  const ids = rows.map((row) => row._id);

          void confirm
            .ask({
              titleKey: 'lis.patients.deleteTitle',
              messageKey: 'lis.patients.deleteMessage',
              color: 'error',
              action: () => api.removeMany(ids),
            })
            .then((ok) => {
              if (!ok) return;
              host.selection.set([]);
              toaster.show({
                icon: 'delete',
                message: transloco.translate('lis.patients.deleted'),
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
          titleKey: 'lis.patients.emptyTitle',
          descriptionKey: 'lis.patients.emptyHint',
          actions: [
            {
              labelKey: 'lis.patients.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.patientsCreate,
              run: () =>
                inject(ModalService).open(
                  PatientFormModal,
                  { data: { value: 'new' } },
                  'top',
                ),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.patients.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class PatientsPage {
  protected readonly PERM = PERM;
  protected readonly age = patientAge;

  private readonly modalService = inject(ModalService);

  /** Deep-linkable create/edit modal: `?patient=new` or `?patient=<id>`. */
  protected readonly patientRoute = injectModalHost().bind({
    param: 'patient',
    open: (value: unknown) =>
      this.modalService.open(PatientFormModal, { data: { value } }, 'top'),
  });
}
