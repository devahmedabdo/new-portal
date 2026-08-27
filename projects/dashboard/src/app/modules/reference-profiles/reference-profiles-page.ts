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
import { ReferenceProfilesApi } from './data-access/reference-profiles.api';
import { ReferenceProfileRow, profileActivation } from './data-access/reference-profiles.models';
import { ReferenceProfileFormModal } from './reference-profile-form-modal';
import { ConditionsSummary } from './conditions-summary';

/**
 * Reference profiles (`/reference-profiles`) — API guide section 13.
 *
 * A profile is a population, not a number: `Female 12–18 years`, `Pregnant, 2nd
 * trimester`. The lab writes each one once here, then supplies per-parameter
 * values against it on the test-configuration screen.
 *
 * The conditions column is the whole point of the list, so it renders them in
 * full rather than a count — two profiles differ only by their conditions.
 */
@Component({
  selector: 'app-reference-profiles-page',
  templateUrl: './reference-profiles-page.html',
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
    ConditionsSummary,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([
      { labelKey: 'lis.referenceProfiles.title', link: ['/reference-profiles'] },
    ]),
    provideDataTable<ReferenceProfileRow>({
      fetch: (query) => inject(ReferenceProfilesApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'lis.referenceProfiles.fields.name', fixed: true },
        { key: 'conditions', labelKey: 'lis.referenceProfiles.fields.conditions' },
        { key: 'isActive', labelKey: 'lis.referenceProfiles.fields.activation' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.referenceProfiles.searchPlaceholder' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.referenceProfiles.emptyTitle',
          descriptionKey: 'lis.referenceProfiles.emptyHint',
          actions: [
            {
              labelKey: 'lis.referenceProfiles.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.referenceProfilesCreate,
              run: () =>
                inject(ModalService).open(
                  ReferenceProfileFormModal,
                  { data: { value: 'new' } },
                  'top',
                ),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.referenceProfiles.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ReferenceProfilesPage {
  protected readonly PERM = PERM;
  protected readonly profileActivation = profileActivation;

  private readonly api = inject(ReferenceProfilesApi);
  private readonly store = injectDataTable<ReferenceProfileRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?profile=new` or `?profile=<id>`. */
  protected readonly profileRoute = injectModalHost().bind({
    param: 'profile',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        ReferenceProfileFormModal,
        { data: { value } },
        'top',
      );
      ref.closed
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((saved) => {
          if (saved) this.store.revalidate();
        });
      return ref;
    },
  });

  /**
   * Retire or reinstate a profile. Retiring takes it out of the candidate set
   * for future results without touching the snapshots already stored on past
   * ones, so it is the safe way to withdraw an interval.
   */
  protected toggleActivation(row: ReferenceProfileRow): void {
    const retiring = row.isActive;
    const request = () =>
      retiring ? this.api.deactivate(row._id) : this.api.activate(row._id);

    const done = () => {
      this.toaster.show({
        icon: retiring ? 'lock' : 'unlock',
        message: this.transloco.translate(
          retiring ? 'lis.referenceProfiles.deactivated' : 'lis.referenceProfiles.activated',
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
        titleKey: 'lis.referenceProfiles.deactivateTitle',
        messageKey: 'lis.referenceProfiles.deactivateMessage',
        color: 'warning',
        // Handed over so the dialog spins on its own button rather than
        // vanishing while the request is still in flight.
        action: request,
      })
      .then((ok) => {
        if (ok) done();
      });
  }

  protected remove(row: ReferenceProfileRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.referenceProfiles.deleteTitle',
        messageKey: 'lis.referenceProfiles.deleteMessage',
        color: 'error',
        // A profile in use by any parameter is refused with 400. The dialog
        // stays open on a failure and the interceptor has already shown the
        // server's reason, so there is nothing to handle here.
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.referenceProfiles.deleted'),
          type: 'error',
          header: this.transloco.translate('common.deleted'),
        });
        this.store.revalidate();
      });
  }
}
