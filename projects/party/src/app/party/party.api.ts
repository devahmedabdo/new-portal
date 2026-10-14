import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../environments/environment';
import { ExtractResult, RoomView } from './party.models';

/** The party API over HTTP: opening and finding rooms, and reading a page for its videos. */
@Injectable({ providedIn: 'root' })
export class PartyApi {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl.replace(/\/+$/, '');

  createRoom(hostName: string, name?: string): Observable<RoomView> {
    return this.http.post<RoomView>(`${this.base}/rooms`, { hostName, ...(name ? { name } : {}) });
  }

  /** `404` (an `ApiError` with the server's message) for a code no room has. */
  getRoom(code: string): Observable<RoomView> {
    return this.http.get<RoomView>(`${this.base}/rooms/${encodeURIComponent(code)}`);
  }

  extract(url: string): Observable<ExtractResult> {
    return this.http.post<ExtractResult>(`${this.base}/extract`, { url });
  }
}
