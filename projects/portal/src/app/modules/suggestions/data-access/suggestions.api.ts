import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';

/**
 * The laboratories' suggestions, answered here — `apps/admin/src/modules/suggestions`
 * (FRONTEND.md there).
 */
export type SuggestionKind = 'feature' | 'improvement' | 'problem';
export type SuggestionState = 'new' | 'reviewing' | 'planned' | 'in_progress' | 'done' | 'declined';
export const SUGGESTION_STATES: SuggestionState[] = ['new', 'reviewing', 'planned', 'in_progress', 'done', 'declined'];
export const SUGGESTION_KINDS: SuggestionKind[] = ['feature', 'improvement', 'problem'];

export interface SuggestionRow {
  _id: string;
  ref: string;
  kind: SuggestionKind;
  title: string;
  details: string;
  area: string;
  authorId: string;
  authorName: string;
  suggestionState: SuggestionState;
  reply: string;
  /** The platform's own note — never shown to the laboratory. */
  internalNote: string;
  doneIn: string;
  answeredAt: string | null;
  hasImage: boolean;
  createdAt: string;
  tenantId: string;
  source: 'cloud' | 'offline';
  customer: { code: string; name: { ar: string; en: string }; hosting: 'cloud' | 'offline' } | null;
}

export interface SuggestionAnswer {
  suggestionState?: SuggestionState;
  reply?: string;
  internalNote?: string;
  doneIn?: string;
}

@Injectable({ providedIn: 'root' })
export class SuggestionsApi {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);
  static readonly PATH = 'suggestions';

  list(filter: { suggestionState?: string; kind?: string; search?: string } = {}): Observable<SuggestionRow[]> {
    const params = new URLSearchParams(Object.entries(filter).filter(([, v]) => !!v) as [string, string][]).toString();
    return this.api.get<SuggestionRow[]>(`${SuggestionsApi.PATH}${params ? `?${params}` : ''}`);
  }

  summary(): Observable<{ new: number }> {
    return this.api.get<{ new: number }>(`${SuggestionsApi.PATH}/summary`);
  }

  answer(id: string, body: SuggestionAnswer): Observable<SuggestionRow> {
    return this.api.patch<SuggestionRow>(`${SuggestionsApi.PATH}/${id}`, body);
  }

  remove(id: string): Observable<void> {
    return this.api.delete<void>(`${SuggestionsApi.PATH}/${id}`);
  }

  image(id: string): Observable<Blob> {
    return this.http.get(`${this.api.baseUrl}/${SuggestionsApi.PATH}/${id}/image`, { responseType: 'blob' });
  }
}
