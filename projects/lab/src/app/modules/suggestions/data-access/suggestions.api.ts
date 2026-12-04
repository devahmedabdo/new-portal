import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';

/**
 * The laboratory's suggestions to the platform — `apps/lab/src/modules/suggestions`
 * (FRONTEND.md there). Every user sends and follows; the platform answers in
 * its portal, and the author's bell hears of it.
 */
export type SuggestionKind = 'feature' | 'improvement' | 'problem';
export const SUGGESTION_KINDS: SuggestionKind[] = ['feature', 'improvement', 'problem'];

/** Not `status` (soft delete's word). */
export type SuggestionState = 'new' | 'reviewing' | 'planned' | 'in_progress' | 'done' | 'declined';
/** The road a suggestion walks — `declined` leaves it. */
export const SUGGESTION_STEPS: SuggestionState[] = ['new', 'reviewing', 'planned', 'in_progress', 'done'];

export interface Suggestion {
  _id: string;
  ref: string;
  kind: SuggestionKind;
  title: string;
  details: string;
  area: string;
  /** The user who sent it (their id on this laboratory's side) and their name then. */
  authorId: string;
  authorName: string;
  suggestionState: SuggestionState;
  /** The platform's answer. */
  reply: string;
  /** The release it shipped in, once done. */
  doneIn: string;
  answeredAt: string | null;
  hasImage: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SuggestionInput {
  kind: SuggestionKind;
  title: string;
  details: string;
  area: string;
  /** A data URL (shrunk by the page), or null for none / to take it away. */
  image?: string | null;
}

@Injectable({ providedIn: 'root' })
export class SuggestionsApi {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);
  static readonly PATH = 'suggestions';

  list(): Observable<Suggestion[]> {
    return this.api.get<Suggestion[]>(SuggestionsApi.PATH);
  }

  get(id: string): Observable<Suggestion> {
    return this.api.get<Suggestion>(`${SuggestionsApi.PATH}/${id}`);
  }

  create(body: SuggestionInput): Observable<Suggestion> {
    return this.api.post<Suggestion>(SuggestionsApi.PATH, body);
  }

  update(id: string, body: Partial<SuggestionInput>): Observable<Suggestion> {
    return this.api.patch<Suggestion>(`${SuggestionsApi.PATH}/${id}`, body);
  }

  remove(id: string): Observable<void> {
    return this.api.delete<void>(`${SuggestionsApi.PATH}/${id}`);
  }

  image(id: string): Observable<Blob> {
    return this.http.get(`${this.api.baseUrl}/${SuggestionsApi.PATH}/${id}/image`, { responseType: 'blob' });
  }
}
