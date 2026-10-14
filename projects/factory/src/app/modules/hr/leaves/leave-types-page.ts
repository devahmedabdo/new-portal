import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { LeaveTypesApi } from '../data-access/hr.api';
import { LeaveTypeRow, usableValue } from '../data-access/hr.models';
import { LeaveTypeFormModal } from './leave-type-form-modal';

/**
 * Leave types (`/hr/leave-types`) — the kinds of leave the factory offers.
 *
 * Configurable data rather than an enum, which is the whole reason this screen
 * exists: adding "study leave" next year is a row here, not a release.
 *
 * The three behavioural flags are columns rather than detail-only fields,
 * because each one changes what happens when somebody asks for this kind of
 * leave — whether it needs granting, whether it draws on a balance, and whether
 * that balance may go under. A list that hid them would make two types that
 * behave completely differently look identical.
 */
@Component({
  selector: 'app-leave-types-page',
  templateUrl: './leave-types-page.html',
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
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<LeaveTypeRow>({
      fetch: (query) => inject(LeaveTypesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'defaultDays', labelKey: 'factory.leaveTypes.fields.defaultDays' },
        { key: 'behaviour', labelKey: 'factory.leaveTypes.fields.behaviour' },
        { key: 'paid', labelKey: 'factory.leaveTypes.fields.paid', hideable: true },
        { key: 'description', labelKey: 'factory.common.fields.description', hideable: true },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.leaveTypes.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['paid', 'requiresApproval', 'tracksBalance', 'isActive'],
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.leaveTypes.emptyTitle',
          descriptionKey: 'factory.leaveTypes.emptyHint',
          actions: [
            {
              labelKey: 'factory.leaveTypes.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.leaveTypesCreate,
              run: () => inject(ModalRouteService).openParam('leaveType', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.leaveTypes.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class LeaveTypesPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;

  private readonly api = inject(LeaveTypesApi);
  private readonly store = injectDataTable<LeaveTypeRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly typeRoute = injectModalHost().bind({
    param: 'leaveType',
    open: (value: unknown) => {
      const ref = this.modalService.open(LeaveTypeFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /** Retiring a type keeps every past request and balance naming it readable. */
  protected toggleActive(row: LeaveTypeRow): void {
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

  protected remove(row: LeaveTypeRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.leaveTypes.deleteTitle',
        messageKey: 'factory.leaveTypes.deleteMessage',
        color: 'error',
        action: () =>
          this.api
            .remove(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.leaveTypes.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
