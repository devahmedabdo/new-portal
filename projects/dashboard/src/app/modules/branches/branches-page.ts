import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space-ui/modal';
import { Badge, Breadcrumb, Btn, PageTitle, provideBreadcrumb, ToastService, TooltipDirective } from '@space-ui/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space-ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { BranchesApi } from './data-access/branches.api';
import { BranchRow, branchActivation } from './data-access/branches.models';
import { BranchFormModal } from './branch-form-modal';

/**
 * Branches (`/branches`) — API guide section 7.4.
 *
 * Three separate lifecycle actions, and conflating them is the trap here:
 * `set-default` picks the branch a visit falls back to, `deactivate` retires a
 * branch from the pickers while keeping its records reachable, and delete is the
 * soft delete. The server refuses to delete a branch that is still assigned to
 * a user, so that failure surfaces as its own toast rather than being hidden.
 */
@Component({
  selector: 'app-branches-page',
  templateUrl: './branches-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    Breadcrumb,
    PageTitle,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([{ labelKey: 'lis.branches.title', link: ['/branches'] }]),
    provideDataTable<BranchRow>({
      fetch: (query) => inject(BranchesApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'lis.branches.fields.name', fixed: true },
        { key: 'code', labelKey: 'lis.branches.fields.code' },
        { key: 'contact', labelKey: 'lis.branches.fields.contact', hideable: true },
        { key: 'isActive', labelKey: 'lis.branches.fields.activation' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.branches.searchPlaceholder' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.branches.emptyTitle',
          descriptionKey: 'lis.branches.emptyHint',
          actions: [
            {
              labelKey: 'lis.branches.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.branchesCreate,
              run: () =>
                inject(ModalService).open(BranchFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.branches.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class BranchesPage {
  protected readonly PERM = PERM;
  protected readonly branchActivation = branchActivation;

  private readonly api = inject(BranchesApi);
  private readonly store = injectDataTable<BranchRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?branch=new` or `?branch=<id>`. */
  protected readonly branchRoute = injectModalHost().bind({
    param: 'branch',
    open: (value: unknown) => {
      const ref = this.modalService.open(BranchFormModal, { data: { value } }, 'top');
      ref.closed
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((saved) => {
          if (saved) this.store.revalidate();
        });
      return ref;
    },
  });

  /** Makes this the branch a visit falls back to when none is chosen. */
  protected setDefault(row: BranchRow): void {
    this.api
      .setDefault(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'circle-check',
          message: this.transloco.translate('lis.branches.defaultSet'),
          type: 'success',
        });
        // Clearing the previous default changes another row too.
        this.store.revalidate();
      });
  }

  /**
   * Retire or restore a branch in the pickers. Retiring hides it from new work
   * without touching its history, so it asks first; reinstating does not.
   */
  protected toggleActivation(row: BranchRow): void {
    const retiring = row.isActive;
    const request = () =>
      retiring ? this.api.deactivate(row._id) : this.api.activate(row._id);

    const done = () => {
      this.toaster.show({
        icon: retiring ? 'lock' : 'unlock',
        message: this.transloco.translate(
          retiring ? 'lis.branches.deactivated' : 'lis.branches.activated',
        ),
        type: retiring ? 'warning' : 'success',
      });
      this.store.revalidate();
    };

    if (!retiring) {
      request().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(done);
      return;
    }

    void this.confirm
      .ask({
        titleKey: 'lis.branches.deactivateTitle',
        messageKey: 'lis.branches.deactivateMessage',
        color: 'warning',
        // Handed over so the dialog spins on its own button rather than
        // vanishing while the request is still in flight.
        action: request,
      })
      .then((ok) => {
        if (ok) done();
      });
  }

  protected remove(row: BranchRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.branches.deleteTitle',
        messageKey: 'lis.branches.deleteMessage',
        color: 'error',
        // A branch still assigned to a user is refused with 400. The dialog
        // stays open on a failure and the interceptor has already toasted the
        // server's reason, so there is nothing to handle here.
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.branches.deleted'),
          type: 'error',
          header: this.transloco.translate('common.deleted'),
        });
        this.store.revalidate();
      });
  }
}
