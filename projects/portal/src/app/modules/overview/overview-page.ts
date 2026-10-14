import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { LangService, localize } from '@space/core-translate';
import { Btn, Icon } from '@space/ui';
import { forkJoin, Observable, of } from 'rxjs';
import { Paginated } from '@space/core-http';
import { catchError, map } from 'rxjs/operators';

import { AuthService } from '../../core/auth/auth.service';
import { PERM } from '../../core/permissions/perm-keys';
import { AdminRolesApi, AdminsApi } from '../admins/data-access/admins.api';
import { TenantsApi } from '../tenants/data-access/tenants.api';

/** One headline number on the overview. */
interface Tile {
  key: string;
  labelKey: string;
  icon: string;
  value: number | null;
  link?: string;
}

/**
 * The portal's landing page.
 *
 * The platform has no aggregate-stats endpoint, so the counts come from the list
 * endpoints themselves: one page of one row each, read off `pagination.total`.
 * That keeps the payload tiny and, unlike a hand-maintained counter, cannot drift
 * from what the lists actually show.
 *
 * Each tile is fetched independently and degrades to a dash on failure: an
 * operator whose role lacks `admins:view` still gets the tenant numbers rather
 * than an error page.
 */
@Component({
  selector: 'app-overview-page',
  templateUrl: './overview-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, RouterLink, Icon, Btn, HasPermDirective],
})
export class OverviewPage {
  protected readonly PERM = PERM;

  private readonly tenants = inject(TenantsApi);
  private readonly admins = inject(AdminsApi);
  private readonly roles = inject(AdminRolesApi);
  private readonly permissions = inject(PermissionsService);
  private readonly auth = inject(AuthService);
  private readonly lang = inject(LangService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly tiles = signal<Tile[]>([]);

  protected readonly operatorName = computed(() => {
    const user = this.auth.user();
    if (!user) return '';
    return localize(user.name, this.lang.lang()) || user.username;
  });

  constructor() {
    this.load();
  }

  private load(): void {
    // `limit: 1` because only the total is wanted; the row itself is discarded.
    const query = { limit: 1 };

    /** The row count a list endpoint reports, or null when the call is not allowed. */
    const total = (page: Paginated<unknown>): number =>
      page.pagination?.mode === 'full' ? page.pagination.total : page.items.length;

    const count = (
      perm: string,
      source: () => Observable<Paginated<unknown>>,
    ): Observable<number | null> =>
      this.permissions.has(perm)
        ? source().pipe(
            map(total),
            // A tile that cannot load shows a dash — it must not take the page down.
            catchError(() => of(null)),
          )
        : of(null);

    forkJoin({
      tenants: count(PERM.tenantsView, () => this.tenants.list(query)),
      admins: count(PERM.adminsView, () => this.admins.list(query)),
      roles: count(PERM.adminRolesView, () => this.roles.list(query)),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((totals) => {
        this.tiles.set([
          {
            key: 'tenants',
            labelKey: 'portal.overview.tenants',
            icon: 'store',
            value: totals.tenants,
            link: '/tenants',
          },
          {
            key: 'admins',
            labelKey: 'portal.overview.admins',
            icon: 'users',
            value: totals.admins,
            link: '/admins',
          },
          {
            key: 'roles',
            labelKey: 'portal.overview.roles',
            icon: 'lock-password',
            value: totals.roles,
            link: '/admin-roles',
          },
        ]);
        this.loading.set(false);
      });
  }
}
