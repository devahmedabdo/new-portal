import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { LisResource } from '../../../core/services/lis-resource';
import { ObjectId } from '../../../core/models/lis.models';
import {
  ParameterReference,
  ParameterReferencePayload,
  ReferenceProfilePayload,
  ReferenceProfileRow,
} from './reference-profiles.models';

/**
 * Reference profiles (API guide section 13).
 *
 * Two resources behind one path: the profiles themselves, and the per-parameter
 * values configured against them. The parameter routes are addressed by
 * PARAMETER id, not by profile — a parameter's list of references is the screen
 * the lab actually configures.
 */
@Injectable({ providedIn: 'root' })
export class ReferenceProfilesApi extends LisResource<
  ReferenceProfileRow,
  ReferenceProfilePayload
> {
  static readonly PATH = 'reference-profiles';
  readonly path = ReferenceProfilesApi.PATH;

  /** Return a retired profile to the candidate set. */
  activate(id: ObjectId): Observable<ReferenceProfileRow> {
    return this.api.patch<ReferenceProfileRow>(`${this.path}/${id}/activate`, {});
  }

  /**
   * Retire a profile from evaluation without deleting it. Distinct from
   * `remove()`: a profile in use by any parameter cannot be deleted at all.
   */
  deactivate(id: ObjectId): Observable<ReferenceProfileRow> {
    return this.api.patch<ReferenceProfileRow>(`${this.path}/${id}/deactivate`, {});
  }

  /** Every reference configured for one test parameter, profile populated. */
  parameterReferences(parameterId: ObjectId): Observable<ParameterReference[]> {
    return this.api.get<ParameterReference[]>(`${this.path}/parameters/${parameterId}`);
  }

  /**
   * Upsert one parameter's values for one profile — sending the same `profile`
   * again replaces that row rather than adding a second.
   */
  setParameterReference(
    parameterId: ObjectId,
    payload: ParameterReferencePayload,
  ): Observable<ParameterReference> {
    return this.api.patch<ParameterReference>(
      `${this.path}/parameters/${parameterId}`,
      payload,
    );
  }

  removeParameterReference(parameterId: ObjectId, profileId: ObjectId): Observable<unknown> {
    return this.api.delete(`${this.path}/parameters/${parameterId}/${profileId}`);
  }
}
