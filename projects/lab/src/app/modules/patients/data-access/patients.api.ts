import { Injectable } from '@angular/core';
import { forkJoin, Observable, of } from 'rxjs';
import { LisResource } from '../../../core/services/lis-resource';
import { ObjectId } from '../../../core/models/lis.models';
import { PatientPayload, PatientRow } from './patients.models';

/**
 * Patients (API guide section 5.1) — the full soft-delete surface: list,
 * lookup, deleted, CRUD, hard delete, restore and a queued Excel export.
 */
@Injectable({ providedIn: 'root' })
export class PatientsApi extends LisResource<PatientRow, PatientPayload> {
  static readonly PATH = 'patients';
  readonly path = PatientsApi.PATH;

  /**
   * Bulk soft delete. The LIS has no bulk endpoint for patients, so the table's
   * multi-select fans out to one DELETE per row and waits for all of them.
   */
  removeMany(ids: readonly ObjectId[]): Observable<unknown> {
    if (ids.length === 0) return of(null);
    return forkJoin(ids.map((id) => this.remove(id)));
  }
}
