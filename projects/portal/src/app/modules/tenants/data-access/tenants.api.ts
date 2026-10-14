import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { AdminResource } from '../../../core/services/admin-resource';
import { ObjectId } from '../../../core/models/admin.models';
import {
  ProvisionResult,
  ProvisionTenantPayload,
  PurgeTenantDataPayload,
  PurgeTenantDataResult,
  ResetOwnerPasswordPayload,
  TenantPayload,
  TenantRow,
  TenantStats,
  TenantUpdatePayload,
} from './tenants.models';

/** `apps/admin/src/modules/tenants` — the platform's core module. */
@Injectable({ providedIn: 'root' })
export class TenantsApi extends AdminResource<TenantRow, TenantPayload> {
  static readonly PATH = 'tenants';
  readonly path = TenantsApi.PATH;

  /** Tenant + owner role + owner user, atomically. The normal way to create one. */
  provision(payload: ProvisionTenantPayload): Observable<ProvisionResult> {
    return this.api.post<ProvisionResult>(`${this.path}/provision`, payload);
  }

  /** `code` is immutable — the tenant's login identifier. */
  override update(id: ObjectId, payload: TenantUpdatePayload): Observable<TenantRow> {
    return this.api.patch<TenantRow>(`${this.path}/${id}`, payload);
  }

  /** Resume a suspended lab: flips `isActive`, which unblocks its users' logins. */
  activate(id: ObjectId): Observable<TenantRow> {
    return this.api.patch<TenantRow>(`${this.path}/${id}/activate`, {});
  }

  /** Suspend a lab. Separate from soft-delete: the record stays visible. */
  deactivate(id: ObjectId): Observable<TenantRow> {
    return this.api.patch<TenantRow>(`${this.path}/${id}/deactivate`, {});
  }

  stats(id: ObjectId): Observable<TenantStats> {
    return this.api.get<TenantStats>(`${this.path}/${id}/stats`);
  }

  /** Sets any one user's password inside the tenant. Returns 204 — no body. */
  resetOwnerPassword(id: ObjectId, payload: ResetOwnerPasswordPayload): Observable<unknown> {
    return this.api.patch(`${this.path}/${id}/reset-owner-password`, payload);
  }

  /**
   * Hard-deletes everything the customer entered and keeps its account (the
   * tenant, its owner role and user, its subscription). Irreversible.
   */
  purgeData(id: ObjectId, payload: PurgeTenantDataPayload): Observable<PurgeTenantDataResult> {
    return this.api.post<PurgeTenantDataResult>(`${this.path}/${id}/purge-data`, payload);
  }
}
