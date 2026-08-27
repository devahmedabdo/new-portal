import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import Echo from 'laravel-echo';
import Pusher from 'pusher-js';
import type {
  ChannelAuthorizationCallback,
  ChannelAuthorizationData,
} from 'pusher-js/types/src/core/auth/options';

import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { HdNotification, NotificationsService } from '../layout/components/notifications/notifications.service';

/** What the broadcast carries. Everything on it is optional but the message. */
interface BroadcastNotification {
  message?: string;
  link?: string;
  type?: string;
  [key: string]: unknown;
}

const SOUND = 'sounds/notify.mp3';
/** The only mark shipped in this app's public folder — the legacy used its logo too. */
const BADGE = 'brand/logo-mini.svg';

/**
 * Live notifications, over the same Pusher channel the legacy portal used.
 *
 * Two things about this transport are not obvious:
 *
 * - **Auth is ours, not Pusher's.** Subscribing to `PORTAL.users.{id}` is a
 *   private channel, so Pusher asks the app to vouch for it. That goes through
 *   `HttpClient` rather than Pusher's own fetch, which is the whole point: the
 *   auth interceptor puts the session token on it, and no token is ever handed
 *   to the Pusher library.
 * - **The channel is per user.** The id is only known once someone is signed
 *   in, so the connection follows the session — it opens on sign-in, moves
 *   when a refresh rotates the token, and closes on logout.
 *
 * A push does not replace the fetched list: it prepends the entry and bumps
 * the badge, so the panel is right immediately and the next `refresh()` still
 * reconciles against the server.
 */
@Injectable({ providedIn: 'root' })
export class EchoService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly notifications = inject(NotificationsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly connected = signal(false);

  private echo: Echo<'pusher'> | null = null;
  /** What the live connection was opened for, so nothing reconnects for free. */
  private connectedFor: string | null = null;

  constructor() {
    effect(() => {
      const token = this.auth.token();
      const userId = this.auth.user()?.id;

      if (!token || userId === undefined || userId === null) {
        this.disconnect();
        return;
      }

      const key = `${userId}:${token}`;
      if (key === this.connectedFor) return;
      this.connect(String(userId), key);
    });

    this.destroyRef.onDestroy(() => this.disconnect());
  }

  private connect(userId: string, key: string): void {
    this.disconnect();
    this.connectedFor = key;

    const echo = new Echo<'pusher'>({
      broadcaster: 'pusher',
      client: new Pusher(environment.pusher.key, {
        cluster: environment.pusher.cluster,
        forceTLS: true,
        // Pusher would otherwise POST the auth itself, with no session token
        // on it. Routing through HttpClient puts the app's interceptors —
        // token, language, error handling — on the call.
        authorizer: (channel: { name: string }) => ({
          authorize: (socketId: string, callback: ChannelAuthorizationCallback) => {
            this.http
              .post(`${environment.apiUrl}broadcasting/auth`, {
                socket_id: socketId,
                channel_name: channel.name,
              })
              .subscribe({
                next: (response) => callback(null, response as ChannelAuthorizationData),
                // Pusher wants an `Error`; the interceptor hands over an ApiError,
                // which is one, and anything else is wrapped rather than dropped.
                error: (error: unknown) =>
                  callback(error instanceof Error ? error : new Error(String(error)), null),
              });
          },
        }),
      }),
    });

    echo.connector.pusher.connection.bind('connected', () => this.connected.set(true));
    echo.connector.pusher.connection.bind('disconnected', () => this.connected.set(false));
    echo.connector.pusher.connection.bind('error', () => this.connected.set(false));

    echo
      .private(`PORTAL.users.${userId}`)
      .notification((payload: BroadcastNotification) => this.receive(payload));

    this.echo = echo;
  }

  private disconnect(): void {
    this.echo?.leaveAllChannels();
    this.echo?.disconnect();
    this.echo = null;
    this.connectedFor = null;
    this.connected.set(false);
  }

  private receive(payload: BroadcastNotification): void {
    const entry: HdNotification = {
      data: {
        message: payload.message ?? '',
        link: payload.link,
        type: payload.type,
      },
      read_at: null,
      created_at: new Date().toISOString(),
    };

    this.notifications.push(entry);
    this.chime();
    this.announce(entry);
  }

  /** Autoplay is refused until the user has interacted; that is not an error. */
  private chime(): void {
    try {
      void new Audio(SOUND).play().catch(() => undefined);
    } catch {
      // No Audio in this environment. The badge still updated.
    }
  }

  /**
   * The OS notification, which is the only part that reaches someone looking
   * at another tab.
   *
   * Permission is asked for at the moment there is something to show, rather
   * than on load — a prompt with nothing behind it is the one people deny.
   */
  private announce(entry: HdNotification): void {
    if (typeof Notification === 'undefined') return;

    const show = (): void => {
      const body = stripMentions(entry.data.message);
      const notice = new Notification(body.slice(0, 80) || 'RETM', {
        body,
        icon: BADGE,
        badge: BADGE,
      });

      const link = entry.data.link;
      if (link) notice.addEventListener('click', () => void this.router.navigateByUrl(link));
    };

    if (Notification.permission === 'granted') {
      show();
      return;
    }
    if (Notification.permission === 'denied') return;

    void Notification.requestPermission().then((permission) => {
      if (permission === 'granted') show();
    });
  }
}

/**
 * `<b i="12">@Ahmed</b>` → `@Ahmed`.
 *
 * An OS notification renders no markup, so the tags would show as literal
 * text. Only the name survives, which is what a person reads anyway.
 */
function stripMentions(message: string): string {
  return message
    .replace(/<b\s+i=['"]?\d+['"]?\s*>@?([^<]+)<\/b>/g, '@$1')
    .replace(/<[^>]+>/g, '')
    .trim();
}
