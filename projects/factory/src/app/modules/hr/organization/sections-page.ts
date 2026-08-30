import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space-ui/modal';
import { Btn, Option, Select, ToastService, TooltipDirective } from '@space-ui/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space-ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { EmployeesApi, SectionsApi } from '../data-access/hr.api';
import { SectionRow, usableValue } from '../data-access/hr.models';
import { SectionFormModal } from './section-form-modal';

/**
 * Sections (`/hr/sections`) — subdivisions of a department.
 *
 * The org chart is exactly two levels, Department then Section, so this is a
 * grouped list rather than a tree widget: a fixed depth needs no cycle
 * detection and no recursive endpoint.
 *
 * The department filter is the one that matters here, because a section only
 * means something inside its department — and because an employee may only hold
 * a section belonging to their own.
 */
@Component({
  selector: 'app-sections-page',
  templateUrl: './sections-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<SectionRow>({
      fetch: (query) => inject(SectionsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'department', labelKey: 'factory.hr.fields.department' },
        { key: 'manager', labelKey: 'factory.hr.fields.manager' },
        { key: 'description', labelKey: 'factory.common.fields.description', hideable: true },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.sections.searchPlaceholder' },
      filter: { active: true, columns: ['departmentId', 'isActive'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.sections.emptyTitle',
          descriptionKey: 'factory.sections.emptyHint',
          actions: [
            {
              labelKey: 'factory.sections.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.sectionsCreate,
              run: () => inject(ModalRouteService).openParam('section', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.sections.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class SectionsPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;

  private readonly api = inject(SectionsApi);
  private readonly employees = inject(EmployeesApi);
  private readonly store = injectDataTable<SectionRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly sectionRoute = injectModalHost().bind({
    param: 'section',
    open: (value: unknown) => {
      const ref = this.modalService.open(SectionFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  protected toggleActive(row: SectionRow): void {
    const next = !row.isActive;
    this.api
      .setActive(row._id, next)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: next ? 'check-mark' : 'pause',
          message: this.transloco.translate(
            next ? 'factory.hr.activated' : 'factory.hr.deactivated',
          ),
          type: next ? 'success' : 'warning',
        });
        this.store.revalidate();
      });
  }

  /** A section with people in it cannot be deleted — offer to show them. */
  protected remove(row: SectionRow): void {
    this.employees
      .bySection(row._id, { limit: 1 })
      .pipe(
        map((page) =>
          page.pagination?.mode === 'full' ? page.pagination.total : page.items.length,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (held) => (held > 0 ? this.showEmployees(row) : this.confirmDelete(row)),
        error: () => this.confirmDelete(row),
      });
  }

  private showEmployees(row: SectionRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.sections.inUseTitle',
        messageKey: 'factory.sections.inUseMessage',
        color: 'warning',
        confirmKey: 'factory.hr.viewEmployees',
      })
      .then((ok) => {
        if (!ok) return;
        void this.router.navigate(['/hr/employees'], {
          queryParams: { 'f.sectionId': row._id },
        });
      });
  }

  private confirmDelete(row: SectionRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.sections.deleteTitle',
        messageKey: 'factory.sections.deleteMessage',
        color: 'error',
      })
      .then((ok) => {
        if (!ok) return;
        this.api
          .remove(row._id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe(() => {
            this.toaster.show({
              icon: 'delete',
              message: this.transloco.translate('factory.sections.deleted'),
              type: 'error',
            });
            this.store.revalidate();
          });
      });
  }
}
