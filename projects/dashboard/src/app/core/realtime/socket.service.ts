import { DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import { io, Socket } from 'socket.io-client';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import {
  AppNotification,
  NotificationsService,
} from '../layout/components/notifications/notifications.service';

/**
 * Socket.IO connection for realtime notifications (API guide section 9).
 *
 * The access token goes in the HANDSHAKE (`auth: { token }`), not in a header
 * — an invalid or missing token disconnects immediately. The server joins the
 * rooms itself (`user:<id>`, `tenant:<id>`, one per branch), so there is
 * nothing to subscribe to on this side; only `notification.created` arrives.
 *
 * The socket follows the session: it connects when a token exists and
 * reconnects with the new token after a refresh rotates it.
 */
@Injectable({ providedIn: 'root' })
export class SocketService {
  private readonly auth = inject(AuthService);
  private readonly notifications = inject(NotificationsService);
  private readonly destroyRef = inject(DestroyRef);

  private socket: Socket | null = null;
  private connectedToken: string | null = null;

  readonly connected = signal(false);

  constructor() {
    // Token changes drive the connection: sign-in connects, refresh
    // reconnects with the rotated token, logout disconnects.
    effect(() => {
      const token = this.auth.token();
      if (!token) {
        this.disconnect();
        return;
      }
      if (token !== this.connectedToken) this.connect(token);
    });

    this.destroyRef.onDestroy(() => this.disconnect());
  }

  private connect(token: string): void {
    this.disconnect();
    this.connectedToken = token;

    const socket = io(environment.socketUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
    });

    socket.on('connect', () => this.connected.set(true));
    socket.on('disconnect', () => this.connected.set(false));
    socket.on('connect_error', () => this.connected.set(false));

    socket.on('notification.created', (payload: AppNotification) => {
      this.notifications.push(payload);
    });

    this.socket = socket;
  }

  private disconnect(): void {
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
    this.socket = null;
    this.connectedToken = null;
    this.connected.set(false);
  }
}
