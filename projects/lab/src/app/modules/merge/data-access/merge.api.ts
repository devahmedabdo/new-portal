import { Injectable, inject } from '@angular/core';
import { ListQuery, Paginated } from '@space/core-http';
import { Observable } from 'rxjs';

import { ObjectId } from '../../../core/models/lis.models';
import { ApiService } from '../../../core/services/api.service';
import { DuplicateGroup, MergeAllFilters, MergeAllPreview, MergeHistoryRow, MergeJob, MergeKind, MergeRequest, MergeResult, MergeReview, ReviewRecord } from './merge.models';

/** `/merge/<patients|doctors>/…` — needs `patients:merge` / `doctors:merge`. */
@Injectable({ providedIn: 'root' })
export class MergeApi {
  private readonly api = inject(ApiService);

  /** Names that fold alike, two records or more, most first. */
  duplicates(kind: MergeKind, query?: ListQuery): Observable<Paginated<DuplicateGroup>> {
    return this.api.list<DuplicateGroup>(`merge/${kind}/duplicates`, query, 'items');
  }

  /** The records side by side, each with what a merge would move. */
  review<R extends ReviewRecord>(kind: MergeKind, ids: readonly ObjectId[]): Observable<MergeReview<R>> {
    return this.api.get<MergeReview<R>>(`merge/${kind}/review?ids=${ids.map(encodeURIComponent).join(',')}`);
  }

  merge(kind: MergeKind, body: MergeRequest): Observable<MergeResult> {
    return this.api.post<MergeResult>(`merge/${kind}`, body);
  }

  history(kind: MergeKind, query?: ListQuery): Observable<Paginated<MergeHistoryRow>> {
    return this.api.list<MergeHistoryRow>(`merge/${kind}/history`, query, 'items');
  }

  /** What merging the whole list would do, with its filters. */
  allPreview(kind: MergeKind, filters: MergeAllFilters): Observable<MergeAllPreview> {
    const params = new URLSearchParams(Object.entries(filters).map(([key, value]) => [key, String(value)])).toString();
    return this.api.get<MergeAllPreview>(`merge/${kind}/all/preview${params ? `?${params}` : ''}`);
  }

  /** «دمج الكل»: every group of the list, in the background — answers the run at once. */
  startAll(kind: MergeKind, filters: MergeAllFilters): Observable<MergeJob> {
    return this.api.post<MergeJob>(`merge/${kind}/all`, filters);
  }

  /** The list's last merge-all run and its progress, or null. */
  latestJob(kind: MergeKind): Observable<MergeJob | null> {
    return this.api.get<MergeJob | null>(`merge/${kind}/all/latest`);
  }
}
