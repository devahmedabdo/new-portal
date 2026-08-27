import { Injectable, inject, signal } from '@angular/core';
import { ListQuery, Paginated, normalizeList } from '@space-core-http';
import { Observable, map, of, tap } from 'rxjs';

import { ApiService, hdQueryParams } from '../../../core/http/api.service';
import { Id, Uuid } from '../../../core/models/hd.models';
import {
  ActivityPayload,
  ActivityRow,
  AlertPayload,
  AlertRow,
  AppVersionPayload,
  AppVersionRow,
  BannedNamePayload,
  BannedNameRow,
  MarketplaceAppDetail,
  MarketplaceAppRow,
  MarketplaceStatusPayload,
  PermissionGroup,
  PlanFeatureAttachment,
  PlanPayload,
  PlanRow,
  RolePayload,
  RoleRow,
  SectionChild,
  SectionChildPayload,
  SectionPayload,
  SectionRow,
  UserPayload,
  UserRow,
} from './settings.models';

/**
 * Settings transports.
 *
 * One class per resource because the paths do not follow a single convention —
 * users and roles sit at the root, sections/banned-names/emails live under
 * `settings/`, activities is spelled `activites`, and packages use
 * `plans/store|update|delete`. A shared base class would have to be overridden
 * more often than it was inherited.
 */

@Injectable({ providedIn: 'root' })
export class UsersApi {
  private readonly api = inject(ApiService);

  list(query?: ListQuery): Observable<Paginated<UserRow>> {
    return this.api.list<UserRow>('users', query);
  }

  create(payload: UserPayload): Observable<UserRow> {
    return this.api.post<UserRow>('users', payload);
  }

  update(uuid: Uuid, payload: UserPayload): Observable<UserRow> {
    return this.api.put<UserRow>(`users/${uuid}`, payload);
  }

  remove(uuid: Uuid): Observable<unknown> {
    return this.api.delete(`users/${uuid}`);
  }
}

/** The roles list plus the permission catalogue it carries. */
export interface RolesPage extends Paginated<RoleRow> {
  permissions: PermissionGroup[];
}

@Injectable({ providedIn: 'root' })
export class RolesApi {
  private readonly api = inject(ApiService);

  private readonly catalogueState = signal<PermissionGroup[]>([]);

  /**
   * The permission catalogue, grouped by module.
   *
   * Cached from the last `list()` because the API has no endpoint that serves
   * it alone — it rides on the roles list. The form modal reads this rather
   * than re-requesting, and `ensureCatalogue()` covers the case where the
   * modal is somehow reached before a list has loaded.
   */
  readonly catalogue = this.catalogueState.asReadonly();

  /**
   * `GET roles` answers `{ items, pagination, permissions }`. `normalizeList`
   * keeps only items+pagination, so the extra key is lifted off the raw
   * response here and stashed for the form.
   */
  list(query?: ListQuery): Observable<RolesPage> {
    return this.api.get<unknown>('roles', hdQueryParams(query)).pipe(
      map((raw) => ({
        ...normalizeList<RoleRow>(raw, 'items'),
        permissions: (raw as { permissions?: PermissionGroup[] })?.permissions ?? [],
      })),
      tap((page) => {
        if (page.permissions.length) this.catalogueState.set(page.permissions);
      }),
    );
  }

  /** Loads the catalogue if nothing has populated it yet. */
  ensureCatalogue(): Observable<PermissionGroup[]> {
    if (this.catalogueState().length) return of(this.catalogueState());
    return this.list().pipe(map((page) => page.permissions));
  }

  get(uuid: Uuid): Observable<RoleRow> {
    return this.api.get<RoleRow>(`roles/${uuid}`);
  }

  create(payload: RolePayload): Observable<RoleRow> {
    return this.api.post<RoleRow>('roles', payload);
  }

  update(uuid: Uuid, payload: RolePayload): Observable<RoleRow> {
    return this.api.put<RoleRow>(`roles/${uuid}`, payload);
  }

  remove(uuid: Uuid): Observable<unknown> {
    return this.api.delete(`roles/${uuid}`);
  }
}

@Injectable({ providedIn: 'root' })
export class SectionsApi {
  private readonly api = inject(ApiService);

  list(query?: ListQuery): Observable<Paginated<SectionRow>> {
    return this.api.list<SectionRow>('settings/sections', query);
  }

  create(payload: SectionPayload): Observable<SectionRow> {
    return this.api.post<SectionRow>('settings/sections', payload);
  }

  update(id: Id, payload: SectionPayload): Observable<SectionRow> {
    return this.api.put<SectionRow>(`settings/sections/${id}`, payload);
  }

  remove(id: Id): Observable<unknown> {
    return this.api.delete(`settings/sections/${id}`);
  }

  /*
   * A sub-section is a section that has a parent — same table, same
   * endpoints, its own id. So it is created, renamed and deleted on its own
   * rather than being a field of the parent; only a brand-new section sends
   * its children inline, because there is no id yet for them to hang off.
   */

  createChild(parentId: Id, payload: SectionChildPayload): Observable<SectionChild> {
    return this.api.post<SectionChild>('settings/sections', { parent: parentId, ...payload });
  }

  updateChild(id: Id, payload: SectionChildPayload): Observable<SectionChild> {
    return this.api.put<SectionChild>(`settings/sections/${id}`, payload);
  }

  removeChild(id: Id): Observable<unknown> {
    return this.api.delete(`settings/sections/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class ActivitiesApi {
  private readonly api = inject(ApiService);

  /** `activites` is the API's spelling, not a typo on our side. */
  private static readonly PATH = 'activites';

  list(query?: ListQuery): Observable<Paginated<ActivityRow>> {
    return this.api.list<ActivityRow>(ActivitiesApi.PATH, query);
  }

  create(payload: ActivityPayload): Observable<ActivityRow> {
    return this.api.post<ActivityRow>(ActivitiesApi.PATH, payload);
  }

  remove(uuid: Uuid): Observable<unknown> {
    return this.api.delete(`${ActivitiesApi.PATH}/${uuid}`);
  }
}

@Injectable({ providedIn: 'root' })
export class AlertsApi {
  private readonly api = inject(ApiService);

  list(query?: ListQuery): Observable<Paginated<AlertRow>> {
    return this.api.list<AlertRow>('alerts', query);
  }

  create(payload: AlertPayload): Observable<AlertRow> {
    return this.api.post<AlertRow>('alerts', payload);
  }

  update(id: Id, payload: AlertPayload): Observable<AlertRow> {
    return this.api.put<AlertRow>(`alerts/${id}`, payload);
  }

  remove(id: Id): Observable<unknown> {
    return this.api.delete(`alerts/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class BannedNamesApi {
  private readonly api = inject(ApiService);

  private static readonly PATH = 'settings/banned-names';

  list(query?: ListQuery): Observable<Paginated<BannedNameRow>> {
    return this.api.list<BannedNameRow>(BannedNamesApi.PATH, query);
  }

  /** Create is a PUT on the collection here — the API's shape, not a slip. */
  create(payload: BannedNamePayload): Observable<BannedNameRow> {
    return this.api.put<BannedNameRow>(BannedNamesApi.PATH, payload);
  }

  remove(id: Id): Observable<unknown> {
    return this.api.delete(`${BannedNamesApi.PATH}/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class MarketplaceApi {
  private readonly api = inject(ApiService);

  private static readonly PATH = 'settings/marketplace';

  list(query?: ListQuery): Observable<Paginated<MarketplaceAppRow>> {
    return this.api.list<MarketplaceAppRow>(`${MarketplaceApi.PATH}/list`, query);
  }

  get(uuid: Uuid): Observable<MarketplaceAppDetail> {
    return this.api.get<MarketplaceAppDetail>(`${MarketplaceApi.PATH}/${uuid}`);
  }

  /** The only write this screen has: move an app to another review state. */
  setStatus(uuid: Uuid, payload: MarketplaceStatusPayload): Observable<unknown> {
    return this.api.patch(`${MarketplaceApi.PATH}/${uuid}`, payload);
  }
}

@Injectable({ providedIn: 'root' })
export class AppVersionsApi {
  private readonly api = inject(ApiService);

  /**
   * A FLAT array, not a list envelope — so it is wrapped into one page here
   * rather than given its own non-paginated table. The data-table store wants
   * `Paginated`, and a handful of apps will never need a second page.
   */
  list(): Observable<Paginated<AppVersionRow>> {
    return this.api.lookup<AppVersionRow>('settings/apps/list').pipe(
      // `null` is the store's own word for "a plain list with no pagination
      // metadata", so the pager stays hidden rather than being told there is
      // exactly one page.
      map((items) => ({ items, pagination: null })),
    );
  }

  update(uuid: Uuid, payload: AppVersionPayload): Observable<AppVersionRow> {
    return this.api.patch<AppVersionRow>(`settings/apps/${uuid}`, payload);
  }
}

/**
 * Plans (الباقات).
 *
 * Verb paths rather than REST — `plans/store`, `plans/update/{uuid}`,
 * `plans/delete/{uuid}` — and the add-ons are attached through a separate call
 * because the plan form and the add-on picker are two different screens.
 */
@Injectable({ providedIn: 'root' })
export class PlansApi {
  private readonly api = inject(ApiService);

  /** A flat array: a handful of plans, never paginated. */
  list(): Observable<PlanRow[]> {
    return this.api.lookup<PlanRow>('plans/list');
  }

  create(payload: PlanPayload): Observable<PlanRow> {
    return this.api.post<PlanRow>('plans/store', payload);
  }

  update(uuid: Uuid, payload: PlanPayload): Observable<PlanRow> {
    return this.api.put<PlanRow>(`plans/update/${uuid}`, payload);
  }

  remove(uuid: Uuid): Observable<unknown> {
    return this.api.delete(`plans/delete/${uuid}`);
  }

  /**
   * Replaces the plan's add-ons wholesale — the payload is the complete set,
   * so an add-on left out is an add-on removed.
   */
  attachFeatures(uuid: Uuid, features: PlanFeatureAttachment[]): Observable<unknown> {
    return this.api.post(`plans/attach/${uuid}`, { features });
  }
}
