import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { LisResource } from '../../../core/services/lis-resource';
import { ObjectId } from '../../../core/models/lis.models';
import { BranchPayload, BranchRow } from './branches.models';

/**
 * Branches (API guide section 7.4). No hard delete and no `/deleted` listing —
 * the module exposes view, create, update, delete and restore only.
 */
@Injectable({ providedIn: 'root' })
export class BranchesApi extends LisResource<BranchRow, BranchPayload> {
  static readonly PATH = 'branches';
  readonly path = BranchesApi.PATH;

  /** Only one branch per tenant is the default; this clears the previous one. */
  setDefault(id: ObjectId): Observable<BranchRow> {
    return this.api.patch<BranchRow>(`${this.path}/${id}/set-default`, {});
  }

  /** Return a retired branch to the pickers. */
  activate(id: ObjectId): Observable<BranchRow> {
    return this.api.patch<BranchRow>(`${this.path}/${id}/activate`, {});
  }

  /**
   * Retire a branch from the pickers while keeping its history addressable.
   * Distinct from `remove()`, which is the soft delete.
   */
  deactivate(id: ObjectId): Observable<BranchRow> {
    return this.api.patch<BranchRow>(`${this.path}/${id}/deactivate`, {});
  }
}
