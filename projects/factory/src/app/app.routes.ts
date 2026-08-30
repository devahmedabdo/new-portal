import { Routes } from '@angular/router';
import { permissionGuard } from '@space-core-permissions';
import { pageHead } from '@space-ui/ui';

import { authGuard, guestGuard } from './core/auth/auth.guard';
import { Blank } from './core/layout/blank/blank';
import { Shell } from './core/layout/shell/shell';
import { DeletedRecordsConfig } from './shared/deleted-records/deleted-records-page';
import {
  ItemCategoriesApi,
  ItemsApi,
  UnitsApi,
  WarehousesApi,
} from './modules/inventory/data-access/inventory.api';
import {
  DepartmentsApi,
  EmployeesApi,
  PositionsApi,
  SectionsApi,
} from './modules/hr/data-access/hr.api';
import { PERM } from './core/permissions/perm-keys';

/**
 * Factory ERP routes.
 *
 * Every screen is lazy-loaded, gated by the permission its endpoints require,
 * and names itself through `pageHead({ … })`. The guards only hide routes — the
 * server re-checks every call, so a hand-typed URL gets a 403 rather than data.
 *
 * The head lives in route `data` rather than in each page's providers because
 * `<app-page-head>` is rendered once by the SHELL, which sits above a route's
 * injector and could not read a route-level provider. It also means a new
 * screen needs no head markup at all.
 *
 * A `/deleted` list is gated on `view_deleted`, never on `view`: those
 * endpoints return 403 without it rather than an empty list, so a route the
 * user could reach would only ever lead to an error.
 */

const INVENTORY_CRUMB = { labelKey: 'factory.inventory.title', link: ['/inventory/items'] };
const SETTINGS_CRUMB = { labelKey: 'sidebar.sections.settings' };
const HR_CRUMB = { labelKey: 'factory.hr.title', link: ['/hr/employees'] };

/**
 * Route data for a restore queue: what the shared screen needs, plus the head.
 *
 * `areaCrumb` keeps the trail honest across areas — an inventory queue sits
 * under Inventory, an HR one under Human Resources.
 */
function deletedRecords(
  config: DeletedRecordsConfig,
  areaCrumb: { labelKey: string; link?: string[] },
  moduleCrumb: { labelKey: string; link: string[] },
) {
  return {
    deleted: config,
    ...pageHead({
      crumbs: [areaCrumb, moduleCrumb, { labelKey: 'factory.deleted.title' }],
      descriptionKey: 'factory.deleted.emptyHint',
    }),
  };
}

const deletedRecordsPage = () =>
  import('./shared/deleted-records/deleted-records-page').then((m) => m.DeletedRecordsPage);

export const routes: Routes = [
  {
    path: 'auth',
    component: Blank,
    canMatch: [guestGuard],
    children: [
      {
        path: 'login',
        loadComponent: () => import('./modules/auth/login/login').then((m) => m.Login),
      },
      { path: '', redirectTo: 'login', pathMatch: 'full' },
    ],
  },
  {
    path: '',
    component: Shell,
    canMatch: [authGuard],
    children: [
      {
        path: '',
        // The overview draws its own greeting, so it declares no head.
        loadComponent: () =>
          import('./modules/overview/overview-page').then((m) => m.OverviewPage),
      },

      // ----- inventory: units of measure ------------------------------------
      // Units come first in dependency order: an item cannot be created before
      // the unit anchoring its quantities exists.
      {
        path: 'inventory/units',
        canMatch: [permissionGuard(PERM.unitsView)],
        data: pageHead({
          crumbs: [INVENTORY_CRUMB, { labelKey: 'factory.units.title', link: ['/inventory/units'] }],
          descriptionKey: 'factory.units.description',
        }),
        loadComponent: () =>
          import('./modules/inventory/units/units-page').then((m) => m.UnitsPage),
      },
      {
        path: 'inventory/units/deleted',
        canMatch: [permissionGuard(PERM.unitsViewDeleted)],
        data: deletedRecords(
          {
            api: UnitsApi,
            restorePerm: PERM.unitsRestore,
            restoredToastKey: 'factory.units.restored',
          },
          INVENTORY_CRUMB,
          { labelKey: 'factory.units.title', link: ['/inventory/units'] },
        ),
        loadComponent: deletedRecordsPage,
      },

      // ----- inventory: item categories --------------------------------------
      {
        path: 'inventory/categories',
        canMatch: [permissionGuard(PERM.itemCategoriesView)],
        data: pageHead({
          crumbs: [
            INVENTORY_CRUMB,
            { labelKey: 'factory.itemCategories.title', link: ['/inventory/categories'] },
          ],
          descriptionKey: 'factory.itemCategories.description',
        }),
        loadComponent: () =>
          import('./modules/inventory/item-categories/item-categories-page').then(
            (m) => m.ItemCategoriesPage,
          ),
      },
      {
        path: 'inventory/categories/deleted',
        canMatch: [permissionGuard(PERM.itemCategoriesViewDeleted)],
        data: deletedRecords(
          {
            api: ItemCategoriesApi,
            restorePerm: PERM.itemCategoriesRestore,
            restoredToastKey: 'factory.itemCategories.restored',
          },
          INVENTORY_CRUMB,
          { labelKey: 'factory.itemCategories.title', link: ['/inventory/categories'] },
        ),
        loadComponent: deletedRecordsPage,
      },

      // ----- inventory: items -------------------------------------------------
      {
        path: 'inventory/items',
        canMatch: [permissionGuard(PERM.itemsView)],
        data: pageHead({
          crumbs: [INVENTORY_CRUMB, { labelKey: 'factory.items.title', link: ['/inventory/items'] }],
          descriptionKey: 'factory.items.description',
        }),
        loadComponent: () =>
          import('./modules/inventory/items/items-page').then((m) => m.ItemsPage),
      },
      {
        path: 'inventory/items/deleted',
        canMatch: [permissionGuard(PERM.itemsViewDeleted)],
        data: deletedRecords(
          {
            api: ItemsApi,
            restorePerm: PERM.itemsRestore,
            restoredToastKey: 'factory.items.restored',
          },
          INVENTORY_CRUMB,
          { labelKey: 'factory.items.title', link: ['/inventory/items'] },
        ),
        loadComponent: deletedRecordsPage,
      },

      // ----- inventory: warehouses --------------------------------------------
      {
        path: 'inventory/warehouses',
        canMatch: [permissionGuard(PERM.warehousesView)],
        data: pageHead({
          crumbs: [
            INVENTORY_CRUMB,
            { labelKey: 'factory.warehouses.title', link: ['/inventory/warehouses'] },
          ],
          descriptionKey: 'factory.warehouses.description',
        }),
        loadComponent: () =>
          import('./modules/inventory/warehouses/warehouses-page').then((m) => m.WarehousesPage),
      },
      {
        path: 'inventory/warehouses/deleted',
        canMatch: [permissionGuard(PERM.warehousesViewDeleted)],
        data: deletedRecords(
          {
            api: WarehousesApi,
            restorePerm: PERM.warehousesRestore,
            restoredToastKey: 'factory.warehouses.restored',
          },
          INVENTORY_CRUMB,
          { labelKey: 'factory.warehouses.title', link: ['/inventory/warehouses'] },
        ),
        loadComponent: deletedRecordsPage,
      },


      // ===== human resources ==================================================
      // The organisation is set up first: an employee needs a department, and
      // their section and position are validated against it as a set.
      {
        path: 'hr/departments',
        canMatch: [permissionGuard(PERM.departmentsView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.departments.title', link: ['/hr/departments'] }],
          descriptionKey: 'factory.departments.description',
        }),
        loadComponent: () =>
          import('./modules/hr/organization/departments-page').then((m) => m.DepartmentsPage),
      },
      {
        path: 'hr/departments/deleted',
        canMatch: [permissionGuard(PERM.departmentsViewDeleted)],
        data: deletedRecords(
          {
            api: DepartmentsApi,
            restorePerm: PERM.departmentsRestore,
            restoredToastKey: 'factory.departments.restored',
          },
          HR_CRUMB,
          { labelKey: 'factory.departments.title', link: ['/hr/departments'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'hr/sections',
        canMatch: [permissionGuard(PERM.sectionsView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.sections.title', link: ['/hr/sections'] }],
          descriptionKey: 'factory.sections.description',
        }),
        loadComponent: () =>
          import('./modules/hr/organization/sections-page').then((m) => m.SectionsPage),
      },
      {
        path: 'hr/sections/deleted',
        canMatch: [permissionGuard(PERM.sectionsViewDeleted)],
        data: deletedRecords(
          {
            api: SectionsApi,
            restorePerm: PERM.sectionsRestore,
            restoredToastKey: 'factory.sections.restored',
          },
          HR_CRUMB,
          { labelKey: 'factory.sections.title', link: ['/hr/sections'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'hr/positions',
        canMatch: [permissionGuard(PERM.positionsView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.positions.title', link: ['/hr/positions'] }],
          descriptionKey: 'factory.positions.description',
        }),
        loadComponent: () =>
          import('./modules/hr/organization/positions-page').then((m) => m.PositionsPage),
      },
      {
        path: 'hr/positions/deleted',
        canMatch: [permissionGuard(PERM.positionsViewDeleted)],
        data: deletedRecords(
          {
            api: PositionsApi,
            restorePerm: PERM.positionsRestore,
            restoredToastKey: 'factory.positions.restored',
          },
          HR_CRUMB,
          { labelKey: 'factory.positions.title', link: ['/hr/positions'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      {
        path: 'hr/employees',
        canMatch: [permissionGuard(PERM.employeesView)],
        data: pageHead({
          crumbs: [HR_CRUMB, { labelKey: 'factory.employees.title', link: ['/hr/employees'] }],
          descriptionKey: 'factory.employees.description',
        }),
        loadComponent: () =>
          import('./modules/hr/employees/employees-page').then((m) => m.EmployeesPage),
      },
      {
        path: 'hr/employees/deleted',
        canMatch: [permissionGuard(PERM.employeesViewDeleted)],
        data: deletedRecords(
          {
            api: EmployeesApi,
            restorePerm: PERM.employeesRestore,
            restoredToastKey: 'factory.employees.restored',
          },
          HR_CRUMB,
          { labelKey: 'factory.employees.title', link: ['/hr/employees'] },
        ),
        loadComponent: deletedRecordsPage,
      },
      // ----- factory staff ----------------------------------------------------
      {
        path: 'users',
        canMatch: [permissionGuard(PERM.usersView)],
        data: pageHead({
          crumbs: [SETTINGS_CRUMB, { labelKey: 'factory.users.title', link: ['/users'] }],
          descriptionKey: 'factory.users.description',
        }),
        loadComponent: () => import('./modules/users/users-page').then((m) => m.UsersPage),
      },
      {
        path: 'users/deleted',
        canMatch: [permissionGuard(PERM.usersViewDeleted)],
        data: pageHead({
          crumbs: [
            SETTINGS_CRUMB,
            { labelKey: 'factory.users.title', link: ['/users'] },
            { labelKey: 'factory.users.deletedTitle' },
          ],
          descriptionKey: 'factory.users.noDeletedHint',
        }),
        loadComponent: () =>
          import('./modules/users/deleted-users-page').then((m) => m.DeletedUsersPage),
      },

      // ----- roles ------------------------------------------------------------
      {
        path: 'roles',
        canMatch: [permissionGuard(PERM.rolesView)],
        data: pageHead({
          crumbs: [SETTINGS_CRUMB, { labelKey: 'factory.roles.title', link: ['/roles'] }],
          descriptionKey: 'factory.roles.description',
        }),
        loadComponent: () => import('./modules/roles/roles-page').then((m) => m.RolesPage),
      },
      {
        path: 'roles/deleted',
        canMatch: [permissionGuard(PERM.rolesViewDeleted)],
        data: pageHead({
          crumbs: [
            SETTINGS_CRUMB,
            { labelKey: 'factory.roles.title', link: ['/roles'] },
            { labelKey: 'factory.roles.deletedTitle' },
          ],
          descriptionKey: 'factory.roles.noDeletedHint',
        }),
        loadComponent: () =>
          import('./modules/roles/deleted-roles-page').then((m) => m.DeletedRolesPage),
      },

      // Where a failed permission guard lands.
      {
        path: 'forbidden',
        loadComponent: () => import('@space-ui/ui').then((m) => m.NoPer),
      },
      { path: '**', redirectTo: '' },
    ],
  },
];
