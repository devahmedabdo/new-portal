import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective, PermissionsService } from '@space-core-permissions';
import { LangService, localize } from '@space-core-translate';
import { Btn, Icon } from '@space-ui/ui';
import { forkJoin, Observable, of } from 'rxjs';
import { Paginated } from '@space-core-http';
import { catchError, map } from 'rxjs/operators';

import { AuthService } from '../../core/auth/auth.service';
import { PERM } from '../../core/permissions/perm-keys';
import { RolesApi, UsersApi } from '../users/data-access/users.api';
import { ItemsApi, WarehousesApi } from '../inventory/data-access/inventory.api';

/** One headline number on the overview. */
interface Tile {
  key: string;
  labelKey: string;
  icon: string;
  value: number | null;
  link: string;
}

/**
 * The ERP's landing page.
 *
 * There is no aggregate-stats endpoint, so the counts come from the list
 * endpoints themselves: one page of one row each, read off `pagination.total`.
 * That keeps the payload tiny and, unlike a hand-maintained counter, cannot
 * drift from what the lists actually show.
 *
 * Each tile is fetched independently and degrades to a dash on failure: a user
 * whose role lacks `erp_roles:view` still gets the staff count rather than an
 * error page.
 *
 * It is deliberately thin. The foundation is all that exists today; when
 * inventory, purchasing and production land, this is where their numbers go —
 * stock on hand, open purchase orders, work orders running — and the tiles
 * below become the least interesting thing on the screen.
 */
@Component({
  selector: 'app-overview-page',
  templateUrl: './overview-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, RouterLink, Icon, Btn, HasPermDirective],
})
export class OverviewPage {
  protected readonly PERM = PERM;

  private readonly users = inject(UsersApi);
  private readonly roles = inject(RolesApi);
  private readonly items = inject(ItemsApi);
  private readonly warehouses = inject(WarehousesApi);
  private readonly permissions = inject(PermissionsService);
  private readonly auth = inject(AuthService);
  private readonly lang = inject(LangService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly tiles = signal<Tile[]>([]);

  protected readonly userName = computed(() => {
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

    /** The row count a list endpoint reports. */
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
      items: count(PERM.itemsView, () => this.items.list(query)),
      warehouses: count(PERM.warehousesView, () => this.warehouses.list(query)),
      users: count(PERM.usersView, () => this.users.list(query)),
      roles: count(PERM.rolesView, () => this.roles.list(query)),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((totals) => {
        // Inventory leads: it is the part of the ERP that actually exists to be
        // worked in, and the settings counts are only interesting occasionally.
        this.tiles.set([
          {
            key: 'items',
            labelKey: 'factory.overview.items',
            icon: 'cube',
            value: totals.items,
            link: '/inventory/items',
          },
          {
            key: 'warehouses',
            labelKey: 'factory.overview.warehouses',
            icon: 'warehouse',
            value: totals.warehouses,
            link: '/inventory/warehouses',
          },
          {
            key: 'users',
            labelKey: 'factory.overview.users',
            icon: 'users',
            value: totals.users,
            link: '/users',
          },
          {
            key: 'roles',
            labelKey: 'factory.overview.roles',
            icon: 'lock-password',
            value: totals.roles,
            link: '/roles',
          },
        ]);
        this.loading.set(false);
      });
  }
}
