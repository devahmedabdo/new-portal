import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { AdminResource } from '../../../core/services/admin-resource';
import { ObjectId } from '../../../core/models/admin.models';
import {
  CatalogueReplacePreview,
  CatalogueReplaceSummary,
  ActivationKeyState,
  CreateActivationPayload,
  CreatedActivation,
  DeleteForeverPreview,
  DeleteForeverResult,
  IssuedLicence,
  IssueLicencePayload,
  LicencesOverview,
  ReissueLicencePayload,
  ProvisionResult,
  ProvisionTenantPayload,
  PurgeTenantDataPayload,
  PrepareMigrationPayload,
  PrepareMigrationResult,
  PurgeTenantDataResult,
  ResetOwnerPasswordPayload,
  TenantPayload,
  TenantRow,
  TenantMigration,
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

  /** What deleting the customer for good would take. Reads only. */
  deleteForeverPreview(id: ObjectId): Observable<DeleteForeverPreview> {
    return this.api.get<DeleteForeverPreview>(`${this.path}/${id}/delete-forever`);
  }

  /**
   * Deletes a customer in the deleted list for good — its data, account, billing,
   * licences and page — and frees its code. The body repeats the code. Irreversible.
   */
  deleteForever(id: ObjectId, code: string): Observable<DeleteForeverResult> {
    return this.api.post<DeleteForeverResult>(`${this.path}/${id}/delete-forever`, { code });
  }

  /** What replacing a cloud customer's catalogue with the platform's would do. Writes nothing. */
  catalogueReplacePreview(id: ObjectId): Observable<CatalogueReplacePreview> {
    return this.api.get<CatalogueReplacePreview>(`${this.path}/${id}/catalogue/replace`);
  }

  /**
   * Replaces a cloud customer's catalogue with the platform's, in place: ids,
   * prices, visits and results kept. The body repeats the customer's code.
   */
  replaceCatalogue(id: ObjectId, code: string): Observable<CatalogueReplaceSummary> {
    return this.api.post<CatalogueReplaceSummary>(`${this.path}/${id}/catalogue/replace`, { code });
  }

  /**
   * Reserves a laboratory that will run on its own server: its `_id` and code,
   * inactive, no users. The offline server is set up with that `_id`.
   */
  reserve(payload: TenantPayload): Observable<TenantRow> {
    return this.api.post<TenantRow>(`${this.path}/reserve`, payload);
  }

  /** The laboratory's latest move online, if any. */
  migration(id: ObjectId): Observable<{ migration: TenantMigration | null }> {
    return this.api.get<{ migration: TenantMigration | null }>(`${this.path}/${id}/migration`);
  }

  /** Issues the migration key — returned this once. Retires any unused earlier key. */
  prepareMigration(id: ObjectId, payload: PrepareMigrationPayload): Observable<PrepareMigrationResult> {
    return this.api.post<PrepareMigrationResult>(`${this.path}/${id}/migration`, payload);
  }

  /** Abandons the open move: its key stops working at once. */
  cancelMigration(id: ObjectId): Observable<{ migration: TenantMigration | null }> {
    return this.api.delete<{ migration: TenantMigration | null }>(`${this.path}/${id}/migration`);
  }

  /** The licences issued to an offline laboratory, whether issuing is set up, and defaults from its package. */
  licences(id: ObjectId): Observable<LicencesOverview> {
    return this.api.get<LicencesOverview>(`${this.path}/${id}/licences`);
  }

  /** A licence for the installation that made `payload.request`. */
  issueLicence(id: ObjectId, payload: IssueLicencePayload): Observable<IssuedLicence> {
    return this.api.post<IssuedLicence>(`${this.path}/${id}/licences`, payload);
  }

  /**
   * New terms for a server already licensed — a feature added, a later end
   * date — with no activation request. The laboratory's server takes the new
   * licence from the platform by itself (or with *Check for an update*).
   */
  reissueLicence(id: ObjectId, payload: ReissueLicencePayload): Observable<IssuedLicence> {
    return this.api.post<IssuedLicence>(`${this.path}/${id}/licences/reissue`, payload);
  }

  /** An issued licence's file, again. */
  licenceFile(id: ObjectId, licenceId: ObjectId): Observable<{ file: string; fileName: string }> {
    return this.api.get<{ file: string; fileName: string }>(`${this.path}/${id}/licences/${licenceId}/file`);
  }

  /** The laboratory's live activation key for its main server — never the key itself — or null; and its branch servers' keys (D40). */
  activation(id: ObjectId): Observable<{ activation: ActivationKeyState | null; branchKeys?: ActivationKeyState[] }> {
    return this.api.get<{ activation: ActivationKeyState | null; branchKeys?: ActivationKeyState[] }>(`${this.path}/${id}/activation`);
  }

  /** A new activation key with these terms — returned this once; the last one is revoked. */
  createActivation(id: ObjectId, payload: CreateActivationPayload): Observable<CreatedActivation> {
    return this.api.post<CreatedActivation>(`${this.path}/${id}/activation`, payload);
  }

  /** The key may license one more installation: the server PC was replaced. */
  resetActivation(id: ObjectId): Observable<{ activation: ActivationKeyState }> {
    return this.api.post<{ activation: ActivationKeyState }>(`${this.path}/${id}/activation/reset`, {});
  }

  /** The key stops working. A licence it already issued runs to its end date. */
  revokeActivation(id: ObjectId): Observable<{ activation: null }> {
    return this.api.delete<{ activation: null }>(`${this.path}/${id}/activation`);
  }

  /** A branch server's key (D40) may license one more installation: that branch's PC was replaced. */
  resetBranchKey(id: ObjectId, keyId: ObjectId): Observable<{ activation: ActivationKeyState }> {
    return this.api.post<{ activation: ActivationKeyState }>(`${this.path}/${id}/activation/branch-keys/${keyId}/reset`, {});
  }

  /** A branch server's key stops working; its place among the branches is free again. */
  revokeBranchKey(id: ObjectId, keyId: ObjectId): Observable<{ activation: null }> {
    return this.api.delete<{ activation: null }>(`${this.path}/${id}/activation/branch-keys/${keyId}`);
  }
}
