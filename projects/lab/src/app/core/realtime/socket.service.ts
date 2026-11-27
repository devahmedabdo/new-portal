import { DestroyRef, DOCUMENT, effect, inject, Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { io, Socket } from 'socket.io-client';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { NotificationsService } from '../layout/components/notifications/notifications.service';
import { FeaturesService } from '../system/features.service';
import { CLIENT_ID, LabChange, isLabChange } from './lab-change';

/**
 * Socket.IO connection for realtime notifications (API guide section 9).
 *
 * The access token goes in the HANDSHAKE (`auth: { token }`), not in a header
 * — an invalid or missing token disconnects immediately. The server joins the
 * rooms itself (`user:<id>`, `tenant:<id>`, one per branch), so there is
 * nothing to subscribe to on this side. Three events arrive: `notification.created`,
 * `subscription.changed` (the plan moved — the features are read again), and
 * `lab.changed` (another tab or PC wrote a visit, a result, a payment or an alert:
 * `changes`, which the live screens follow through `onLabChanges()`).
 *
 * The socket follows the session: it connects when a token exists and
 * reconnects with the new token after a refresh rotates it.
 *
 * An event only reaches a tab that is connected AT THAT MOMENT. What was sent
 * while it was not — the network dropped, the PC slept, the token rotated —
 * is still in the database, so the badge is asked again when the socket comes
 * back and when the tab is looked at again (at most once a minute), rather
 * than waiting for someone to open the bell.
 */
const RECHECK_AT_MOST_EVERY_MS = 60_000;

@Injectable({ providedIn: 'root' })
export class SocketService {
  private readonly auth = inject(AuthService);
  private readonly notifications = inject(NotificationsService);
  private readonly features = inject(FeaturesService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);

  private socket: Socket | null = null;
  private connectedToken: string | null = null;
  private everConnected = false;
  private lastRecheck = 0;

  readonly connected = signal(false);
  /** Other tabs' and PCs' writes — never this tab's own — and `all` after a gap in the connection. */
  readonly changes = new Subject<LabChange>();

  constructor() {
    const onVisible = () => {
      if (this.document.visibilityState === 'visible') this.recheck();
    };
    this.document.addEventListener('visibilitychange', onVisible);
    this.destroyRef.onDestroy(() => this.document.removeEventListener('visibilitychange', onVisible));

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

    socket.on('connect', () => {
      this.connected.set(true);
      // Back after a gap (not the first connection, which the start-up count covers).
      if (this.everConnected) {
        this.recheck(true);
        // Whatever other PCs wrote meanwhile was announced to nobody here: the live screens look again.
        this.changes.next({ area: 'all', visitId: null, by: null, at: new Date().toISOString() });
      }
      this.everConnected = true;
    });
    socket.on('disconnect', () => this.connected.set(false));
    socket.on('connect_error', () => this.connected.set(false));

    // Normally the user's own row; `push` checks, since a broadcast is not one.
    socket.on('notification.created', (payload: unknown) => {
      this.notifications.push(payload);
    });

    // What the lab may do changed — a package, a renewal, a status, a new
    // licence. The server already enforces it; the menus ask `/init` again.
    socket.on('subscription.changed', () => this.features.refresh());

    // Another tab or PC wrote: this tab's own write comes back too, and is dropped (it refreshed already).
    socket.on('lab.changed', (payload: unknown) => {
      if (isLabChange(payload) && payload.by !== CLIENT_ID) this.changes.next(payload);
    });

    this.socket = socket;
  }

  /** Asks for the unread count again — signed in only, and not more than once a minute unless `now`. */
  private recheck(now = false): void {
    if (!this.auth.token()) return;
    if (!now && Date.now() - this.lastRecheck < RECHECK_AT_MOST_EVERY_MS) return;
    this.lastRecheck = Date.now();
    this.notifications.refreshCount();
    // A plan change sent while this tab was not connected is caught here.
    this.features.refresh();
  }

  private disconnect(): void {
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
    this.socket = null;
    this.connectedToken = null;
    this.connected.set(false);
  }
}
