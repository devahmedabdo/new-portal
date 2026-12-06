import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';
import { Page, PairingCode, WhatsappChat, WhatsappMessage, WhatsappStatus } from './whatsapp.models';

/** `/whatsapp` — the platform's own WhatsApp number (`apps/admin/src/modules/whatsapp`, FRONTEND.md there). */
@Injectable({ providedIn: 'root' })
export class WhatsappApi {
  static readonly PATH = 'whatsapp';
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);

  status(): Observable<WhatsappStatus> {
    return this.api.get<WhatsappStatus>(`${WhatsappApi.PATH}/status`);
  }

  connect(): Observable<WhatsappStatus> {
    return this.api.post<WhatsappStatus>(`${WhatsappApi.PATH}/connect`);
  }

  pairingCode(phone: string): Observable<PairingCode> {
    return this.api.post<PairingCode>(`${WhatsappApi.PATH}/pairing-code`, { phone });
  }

  logout(): Observable<WhatsappStatus> {
    return this.api.post<WhatsappStatus>(`${WhatsappApi.PATH}/logout`);
  }

  test(phone: string): Observable<WhatsappMessage> {
    return this.api.post<WhatsappMessage>(`${WhatsappApi.PATH}/test`, { phone });
  }

  summary(): Observable<{ unread: number }> {
    return this.api.get<{ unread: number }>(`${WhatsappApi.PATH}/summary`);
  }

  chats(query: { search?: string; unread?: boolean; page?: number; limit?: number }): Observable<Page<WhatsappChat>> {
    const params = new URLSearchParams();
    if (query.search) params.set('search', query.search);
    if (query.unread) params.set('unread', '1');
    if (query.page) params.set('page', String(query.page));
    if (query.limit) params.set('limit', String(query.limit));
    const qs = params.toString();
    return this.api.get<Page<WhatsappChat>>(`${WhatsappApi.PATH}/chats${qs ? `?${qs}` : ''}`);
  }

  chatByPhone(phone: string): Observable<{ chat: WhatsappChat | null }> {
    return this.api.get<{ chat: WhatsappChat | null }>(`${WhatsappApi.PATH}/chats/by-phone?phone=${encodeURIComponent(phone)}`);
  }

  chat(id: string): Observable<WhatsappChat> {
    return this.api.get<WhatsappChat>(`${WhatsappApi.PATH}/chats/${id}`);
  }

  /** One page, NEWEST FIRST — `page=2` goes back. */
  messages(chatId: string, page = 1): Observable<Page<WhatsappMessage>> {
    return this.api.get<Page<WhatsappMessage>>(`${WhatsappApi.PATH}/chats/${chatId}/messages?page=${page}`);
  }

  reply(chatId: string, text: string): Observable<WhatsappMessage> {
    return this.api.post<WhatsappMessage>(`${WhatsappApi.PATH}/chats/${chatId}/messages`, { text });
  }

  /** A first message to a number with no chat yet. */
  sendTo(phone: string, text: string): Observable<WhatsappMessage> {
    return this.api.post<WhatsappMessage>(`${WhatsappApi.PATH}/messages`, { phone, text });
  }

  markRead(chatId: string): Observable<{ ok: boolean }> {
    return this.api.post<{ ok: boolean }>(`${WhatsappApi.PATH}/chats/${chatId}/read`);
  }

  saveProspect(chatId: string): Observable<WhatsappChat> {
    return this.api.post<WhatsappChat>(`${WhatsappApi.PATH}/chats/${chatId}/prospect`);
  }

  notProspect(chatId: string): Observable<WhatsappChat> {
    return this.api.post<WhatsappChat>(`${WhatsappApi.PATH}/chats/${chatId}/not-a-prospect`);
  }

  media(messageId: string): Observable<Blob> {
    return this.http.get(`${this.api.baseUrl}/${WhatsappApi.PATH}/messages/${messageId}/media`, { responseType: 'blob' });
  }
}
