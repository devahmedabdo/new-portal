import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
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
import { TenantsApi } from '../data-access/tenants.api';
import { COUNTRY_CODES, countryOf } from '../../../core/models/countries';
import { activationOf, TENANT_TYPES, TenantRow } from '../data-access/tenants.models';
import { TenantFormModal } from './tenant-form-modal';

/**
 * Tenants (`/tenants`) — the labs the platform hosts.
 *
 * Row actions rather than bulk ones: the admin API takes exactly one id per
 * write (no `/bulk` endpoints), so a multi-select menu would only be fanning out
 * requests behind the operator's back. Suspend/resume sits on the row because it
 * is the switch reached for most often — it is what stops a lab from signing in.
 */
@Component({
  selector: 'app-tenants-page',
  templateUrl: './tenants-page.html',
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
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    DatePipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<TenantRow>({
      fetch: (query) => inject(TenantsApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'portal.tenants.fields.name', fixed: true },
        { key: 'code', labelKey: 'portal.tenants.fields.code' },
        // What kind of customer it is — a laboratory, a pharmacy, a clinic.
        { key: 'type', labelKey: 'portal.tenants.fields.type' },
        { key: 'contact', labelKey: 'portal.tenants.fields.contact', hideable: true },
        { key: 'isActive', labelKey: 'portal.tenants.fields.activation' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'createdAt', labelKey: 'portal.tenants.fields.createdAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.tenants.searchPlaceholder' },
      // Each of these is in the server's `allowed_filter_fields`; a key that is
      // not would be dropped and every row would come back unfiltered.
      filter: { active: true, columns: ['type', 'country', 'isActive', 'status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.tenants.emptyTitle',
          descriptionKey: 'portal.tenants.emptyHint',
          actions: [
            {
              labelKey: 'portal.tenants.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.tenantsCreate,
              run: () =>
                inject(ModalService).open(TenantFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'portal.tenants.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TenantsPage {
  protected readonly PERM = PERM;
  protected readonly activationOf = activationOf;
  protected readonly types = TENANT_TYPES;
  protected readonly countries = COUNTRY_CODES;
  protected readonly countryOf = countryOf;

  private readonly api = inject(TenantsApi);
  private readonly store = injectDataTable<TenantRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?tenant=new` or `?tenant=<id>`. */
  protected readonly tenantRoute = injectModalHost().bind({
    param: 'tenant',
    open: (value: unknown) => {
      const ref = this.modalService.open(TenantFormModal, { data: { value } }, 'top');
      // The modal resolves `true` only when a save landed, so a cancelled
      // dialog costs no refetch.
      ref.closed
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((saved) => {
          if (saved) this.store.revalidate();
        });
      return ref;
    },
  });

  protected openDetail(row: TenantRow): void {
    void this.router.navigate(['/tenants', row._id]);
  }

  /**
   * Suspend or resume. Suspending cuts every user of that lab off at the login,
   * so it asks first; resuming is harmless and does not.
   */
  protected toggleActivation(row: TenantRow): void {
    const suspending = row.isActive;
    const request = () => (suspending ? this.api.deactivate(row._id) : this.api.activate(row._id));
    const done = () => {
      this.toaster.show({
        icon: suspending ? 'lock' : 'unlock',
        message: this.transloco.translate(
          suspending ? 'portal.tenants.suspended' : 'portal.tenants.resumed',
        ),
        type: suspending ? 'warning' : 'success',
      });
      this.store.revalidate();
    };

    if (!suspending) {
      request().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(done);
      return;
    }

    void this.confirm
      .ask({
        titleKey: 'portal.tenants.suspendTitle',
        messageKey: 'portal.tenants.suspendMessage',
        color: 'warning',
        // Handed over, so the dialog spins until the lab is actually suspended.
        action: request,
      })
      .then((ok) => {
        if (ok) done();
      });
  }

  /** Soft delete — the record leaves this list and shows up under deleted tenants. */
  protected remove(row: TenantRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.tenants.deleteTitle',
        messageKey: 'portal.tenants.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.tenants.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
