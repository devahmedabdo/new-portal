import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';
import { CultureReadingPayload, CultureRow, MicrobiologyLists, MicrobiologyListsView } from './microbiology.models';

/**
 * The laboratory's organisms, antibiotics and panels (`/microbiology`).
 * Reading takes only a signed-in user — whoever enters a culture picks from
 * them; saving takes `test-definitions:update`.
 */
@Injectable({ providedIn: 'root' })
export class MicrobiologyApi {
  private readonly api = inject(ApiService);

  /** The lab's lists — or the standard ones (`isDefault`) until it saves its own. */
  lists(): Observable<MicrobiologyListsView> {
    return this.api.get<MicrobiologyListsView>('microbiology');
  }

  /** The standard lists, to start again from. Writes nothing. */
  defaults(): Observable<MicrobiologyLists> {
    return this.api.get<MicrobiologyLists>('microbiology/defaults');
  }

  /** All three lists, whole. 422 names the row: a code twice, a panel naming a drug not in the list. */
  save(lists: MicrobiologyLists): Observable<MicrobiologyListsView> {
    return this.api.put<MicrobiologyListsView>('microbiology', lists);
  }

  /** Every culture on the bench — drawn, result not entered — oldest first (`results:view`). */
  cultures(): Observable<CultureRow[]> {
    return this.api.get<CultureRow[]>('microbiology/cultures');
  }

  /** One reading of a culture; answers with the culture as the list shows it (`results:create`). */
  addReading(itemId: string, payload: CultureReadingPayload): Observable<CultureRow> {
    return this.api.post<CultureRow>(`microbiology/cultures/${itemId}/log`, payload);
  }
}
