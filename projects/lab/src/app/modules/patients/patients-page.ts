import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Btn, Option, Select, ToastService } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar, refreshOnClose } from '@space/ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { PatientsApi } from './data-access/patients.api';
import { PatientRow, patientAge } from './data-access/patients.models';
import { PatientFormModal } from './patient-form-modal';
import { MAX_MERGED } from '../merge/data-access/merge.models';
import { injectOpenMerge } from '../merge/merge-kind';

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
    Select,
    Option,
    Btn,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    RouterLink,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<PatientRow>({
      fetch: (query) => inject(PatientsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.patients.fields.code', fixed: true },
        { key: 'name', labelKey: 'lis.patients.fields.name' },
        { key: 'gender', labelKey: 'lis.patients.fields.gender', hideable: true },
        { key: 'age', labelKey: 'lis.patients.fields.age', hideable: true },
        { key: 'phone', labelKey: 'lis.patients.fields.phone' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'actions', labelKey: 'common.actions' },
      ],

      limiter: true,
      search: { placeholder: 'lis.patients.searchPlaceholder' },
      filter: { active: true, columns: ['gender', 'bloodGroup', 'status'] },

      bulkActions: {
        actions: [
          {
            id: 'delete',
            labelKey: 'common.delete',
            icon: 'delete',
            danger: true,
            perm: PERM.patientsDelete,
          },
          {
            // The rows picked, side by side — for files the duplicates list cannot pair by name.
            id: 'merge',
            labelKey: 'lis.merge.patients.bulk',
            icon: 'merge',
            perm: PERM.patientsMerge,
          },
        ],
        trackBy: (row) => row._id,
        onAction: (action, rows, host) => {
          if (action.id === 'merge') {
            const store = injectDataTable<PatientRow>();
            injectOpenMerge()('patients', rows.slice(0, MAX_MERGED + 1).map((row) => row._id), () => {
              host.selection.set([]);
              store.revalidate();
            });
            return;
          }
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
  private readonly router = inject(Router);

  /** Deep-linkable create/edit modal: `?patient=new` or `?patient=<id>`. */
  protected readonly patientRoute = injectModalHost().bind({
    param: 'patient',
    open: (value: unknown) =>
      refreshOnClose(this.modalService.open(PatientFormModal, { data: { value } }, 'top')),
  });

  /** A row opens the patient's page: their details, visits, invoices, payments and results. */
  protected open(row: PatientRow): void {
    void this.router.navigate(['/patients', row._id]);
  }
}
