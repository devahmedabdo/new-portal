import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { injectModalHost, ModalService, provideModal } from '@space-ui/modal';
import { Breadcrumb, Btn, Option, PageTitle, provideBreadcrumb, Select } from '@space-ui/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, provideDataTable, Toolbar } from '@space-ui-entity';

import { VISIT_PRIORITIES, VISIT_STATUSES } from '../../core/models/lis.enums';
import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { VisitsApi } from './data-access/visits.api';
import { VisitRow, visitPatient } from './data-access/visits.models';
import { VisitFormModal } from './visit-form-modal';

/**
 * Visits (`/visits`) — the reception worklist (API guide section 5.5).
 *
 * A row's status is DERIVED from its items, so this list is read-only: the
 * only writes happen on the visit detail screen (sample collection) and in
 * result entry. Clicking a row opens that detail screen.
 */
@Component({
  selector: 'app-visits-page',
  templateUrl: './visits-page.html',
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
    DatePipe,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([{ labelKey: 'lis.visits.title', link: ['/visits'] }]),
    provideDataTable<VisitRow>({
      fetch: (query) => inject(VisitsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.visits.fields.code', fixed: true },
        { key: 'patient', labelKey: 'lis.visits.fields.patient' },
        { key: 'priority', labelKey: 'lis.visits.fields.priority', hideable: true },
        { key: 'status', labelKey: 'common.status' },
        { key: 'createdAt', labelKey: 'lis.visits.fields.createdAt', hideable: true },
      ],

      limiter: true,
      search: { placeholder: 'lis.visits.searchPlaceholder' },
      filter: { active: true, columns: ['status', 'priority'] },
      export: { path: VisitsApi.PATH, title: 'lis.visits.title' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.visits.emptyTitle',
          descriptionKey: 'lis.visits.emptyHint',
          actions: [
            {
              labelKey: 'lis.visits.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.visitsCreate,
              run: () =>
                inject(ModalService).open(VisitFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.visits.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class VisitsPage {
  protected readonly PERM = PERM;
  protected readonly statuses = VISIT_STATUSES;
  protected readonly priorities = VISIT_PRIORITIES;
  protected readonly patientOf = visitPatient;

  private readonly router = inject(Router);
  private readonly modalService = inject(ModalService);

  /** Deep-linkable "new visit" modal: `?visit=new`. */
  protected readonly visitRoute = injectModalHost().bind({
    param: 'visit',
    open: (value: unknown) =>
      this.modalService.open(VisitFormModal, { data: { value } }, 'top'),
  });

  protected openVisit(visit: VisitRow): void {
    void this.router.navigate(['/visits', visit._id]);
  }
}
