import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from './api.service';
import { NotificationRow, ObjectId } from '../models/erp.models';

/** What the notification centre filters on. Every field optional. */
export interface NotificationListQuery {
  page?: number;
  limit?: number;
  unreadOnly?: boolean;
  category?: string;
  notificationType?: string;
  priority?: string;
  notificationStatus?: string;
  /** The derived 'what must I actually do' view. */
  actionableOnly?: boolean;
}

/** One person's settings. The inbox itself cannot be switched off. */
export interface NotificationPreferences {
  realtimeEnabled: boolean;
  categories: {
    category: string;
    enabled: boolean;
    realtime: boolean;
  }[];
}

/** A page of the caller's own inbox, with the unread count alongside. */
export interface NotificationPage {
  data: NotificationRow[];
  /** Unread across the whole inbox, not just this page — it is the bell's number. */
  unread: number;
  pagination: { total: number; page: number; limit: number; pages: number };
}

/**
 * `apps/erp/src/modules/notifications`.
 *
 * A core service, like the audit trail: the inbox belongs to the shell rather
 * than to any feature, and the bell in the header is its first caller.
 *
 * EVERY ROUTE IS ALREADY SCOPED TO THE SIGNED-IN USER — the recipient comes from
 * the token and no endpoint accepts one — so nothing here takes a user id, and
 * there is no way to ask for somebody else's inbox.
 *
 * There is no create: notifications are raised by the modules that know
 * something happened, never posted by a client.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsApi {
  private readonly api = inject(ApiService);
  private readonly path = 'notifications';

  list(options: NotificationListQuery = {}) {
    const params = new URLSearchParams();

    // Only what was actually asked for. An empty value sent as the string
    // 'undefined' would be rejected by the server's enum check.
    for (const [key, value] of Object.entries(options)) {
      if (value === undefined || value === null || value === '') continue;
      params.set(key, String(value));
    }

    const query = params.toString();
    return this.api.get<NotificationPage>(`${this.path}${query ? '?' + query : ''}`);
  }

  /**
   * Just the number on the bell.
   *
   * Its own endpoint because the header asks on every page and does not want the
   * rows — a list call to render one integer is twenty documents wasted.
   */
  unreadCount(): Observable<{ unread: number }> {
    return this.api.get<{ unread: number }>(`${this.path}/unread-count`);
  }

  /**
   * 'I have dealt with this.'
   *
   * A different act from reading it — and the one that clears a work item from
   * the inbox. Not every notification offers it: only those the catalogue
   * marked `requiresAcknowledgement`.
   */
  acknowledge(id: ObjectId): Observable<NotificationRow> {
    return this.api.patch<NotificationRow>(`${this.path}/${id}/acknowledge`, {});
  }

  /** My own settings, every category filled in with its default. */
  preferences(): Observable<NotificationPreferences> {
    return this.api.get<NotificationPreferences>(`${this.path}/preferences`);
  }

  /**
   * Write my own settings.
   *
   * There is no user id, here or in the body: the server takes the recipient
   * from the token, so there is no way to mute somebody else's notifications.
   */
  updatePreferences(
    patch: Partial<NotificationPreferences>,
  ): Observable<NotificationPreferences> {
    return this.api.patch<NotificationPreferences>(
      `${this.path}/preferences`,
      patch,
    );
  }

  markRead(id: ObjectId): Observable<NotificationRow> {
    return this.api.patch<NotificationRow>(`${this.path}/${id}/read`, {});
  }

  markAllRead(): Observable<{ updated: number }> {
    return this.api.patch<{ updated: number }>(`${this.path}/read-all`, {});
  }

  /** Dismiss: leaves the inbox, keeps the row. */
  dismiss(id: ObjectId): Observable<unknown> {
    return this.api.delete(`${this.path}/${id}`);
  }
}
