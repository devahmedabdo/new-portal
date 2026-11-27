import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LangService, localize, LocalizedPipe } from '@space/core-translate';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { Badge, BreadcrumbProvider, Btn, Icon, Loading, ToastService } from '@space/ui';

import { ObjectId } from '../../../core/models/admin.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { TenantsApi } from '../data-access/tenants.api';
import { activationOf, TenantRow, TenantStats } from '../data-access/tenants.models';
import { PurgeTenantDataModal } from './purge-tenant-data-modal';
import { ReplaceCatalogueModal } from './replace-catalogue-modal';
import { ResetOwnerPasswordModal } from './reset-owner-password-modal';
import { TenantCatalogueModal } from './tenant-catalogue-modal';
import { TenantFormModal } from '../list/tenant-form-modal';
import { TenantSubscriptionPanel } from '../subscription/tenant-subscription-panel';
import { TenantMigrationPanel } from './tenant-migration-panel';
import { TenantLicencePanel } from './tenant-licence-panel';

/**
 * One tenant (`/tenants/:id`) — the lab's record, its headline counts, and the
 * lifecycle switches that act on it.
 *
 * The counts come from `GET /tenants/:id/stats` (users + roles). They are the
 * only window the platform has into a lab's contents: the admin API deliberately
 * exposes no endpoint that reads a tenant's own data.
 */
@Component({
  selector: 'app-tenant-detail-page',
  templateUrl: './tenant-detail-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Btn,
    Badge,
    Icon,
    Loading,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    DatePipe,
    TenantSubscriptionPanel,
    TenantMigrationPanel,
    TenantLicencePanel,
  ],
})
export class TenantDetailPage {
  protected readonly PERM = PERM;
  protected readonly activationOf = activationOf;

  private readonly api = inject(TenantsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly licencePanel = viewChild(TenantLicencePanel);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  /*
   * Resolves to the root `PageHeadService` — the one the shell renders — because
   * this page declares no breadcrumb provider of its own. The route stops at
   * "Tenants"; the trailing crumb is the lab's own name, set once it lands.
   */
  private readonly breadcrumb = inject(BreadcrumbProvider);
  private readonly lang = inject(LangService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly tenant = signal<TenantRow | null>(null);
  protected readonly stats = signal<TenantStats | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal(false);
  protected readonly busy = signal(false);

  protected readonly tenantId: ObjectId = String(this.route.snapshot.paramMap.get('id') ?? '');

  /** A deleted tenant is restorable, not editable — the write endpoints refuse it. */
  protected readonly isDeleted = computed(() => this.tenant()?.status === 'deleted');

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadError.set(false);

    this.api
      .get(this.tenantId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (tenant) => {
          this.tenant.set(tenant);
          this.breadcrumb.dynamicLabel.set(localize(tenant.name, this.lang.lang()) || tenant.code);
          this.loading.set(false);
          this.loadStats();
        },
        error: () => {
          this.loading.set(false);
          this.loadError.set(true);
        },
      });
  }

  /** Counts are secondary: a failure here leaves the record on screen. */
  private loadStats(): void {
    this.api
      .stats(this.tenantId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (stats) => this.stats.set(stats),
        error: () => this.stats.set(null),
      });
  }

  protected edit(): void {
    const ref = this.modals.open(TenantFormModal, { data: { value: this.tenantId } }, 'top');
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.load());
  }

  /**
   * Push the platform catalogue into this lab.
   *
   * Additive and safe to repeat: rows the lab already has are skipped, never
   * overwritten, so re-running it cannot revert a price or a name the lab
   * changed itself. `POST /tenants/provision` already ran it once unless the
   * lab was provisioned with `seedCatalogue: false`.
   */
  protected importCatalogue(): void {
    const tenant = this.tenant();
    if (!tenant) return;

    this.modals.open(
      TenantCatalogueModal,
      { data: { tenantId: this.tenantId, tenantName: tenant.name } },
      'top',
    );
  }

  protected resetOwnerPassword(): void {
    this.modals.open(
      ResetOwnerPasswordModal,
      { data: { tenantId: this.tenantId } },
      'center',
    );
  }

  /**
   * Suspend or resume. Suspending is what actually blocks the lab's users from
   * signing in, so it asks first; resuming is harmless.
   */
  protected toggleActivation(): void {
    const tenant = this.tenant();
    if (!tenant) return;

    const suspending = tenant.isActive;
    const request = () =>
      suspending ? this.api.deactivate(this.tenantId) : this.api.activate(this.tenantId);
    const done = () => {
      this.toaster.show({
        icon: suspending ? 'lock' : 'unlock',
        message: this.transloco.translate(
          suspending ? 'portal.tenants.suspended' : 'portal.tenants.resumed',
        ),
        type: suspending ? 'warning' : 'success',
      });
      this.load();
    };

    if (!suspending) {
      this.busy.set(true);
      request()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.busy.set(false);
            done();
          },
          error: () => this.busy.set(false),
        });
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

  /** The platform's catalogue in place of this customer's — previewed, then confirmed by its code. */
  protected replaceCatalogue(): void {
    const tenant = this.tenant();
    if (!tenant) return;
    const ref = this.modals.open(
      ReplaceCatalogueModal,
      { data: { tenantId: this.tenantId, code: tenant.code, name: tenant.name } },
      'center',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((replaced) => {
      if (replaced) this.loadStats();
    });
  }

  /** Wipe the customer's data and keep its account; the counts behind change. */
  protected purgeData(): void {
    const tenant = this.tenant();
    if (!tenant) return;

    const ref = this.modals.open(
      PurgeTenantDataModal,
      { data: { tenantId: this.tenantId, code: tenant.code, name: tenant.name } },
      'center',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((purged) => {
      if (purged) this.loadStats();
    });
  }

  protected remove(): void {
    void this.confirm
      .ask({
        titleKey: 'portal.tenants.deleteTitle',
        messageKey: 'portal.tenants.deleteMessage',
        color: 'error',
        action: () => this.api.remove(this.tenantId),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.tenants.deleted'),
          type: 'error',
        });
        void this.router.navigate(['/tenants']);
      });
  }

  protected restore(): void {
    this.busy.set(true);
    this.api
      .restore(this.tenantId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.toaster.show({
            icon: 'reload',
            message: this.transloco.translate('portal.tenants.restored'),
            type: 'success',
          });
          this.load();
        },
        error: () => this.busy.set(false),
      });
  }

  /**
   * A package was set. A customer on its own server takes its features from its
   * LICENCE, so the new package changes nothing there until the licence does —
   * the licence panel offers the new terms, filled from the package.
   */
  protected planSet(tenant: TenantRow): void {
    if (tenant.hosting === 'offline') this.licencePanel()?.offerPackageTerms();
  }
}
