import { Injectable, signal } from '@angular/core';
import type { Socket } from 'socket.io-client';

import { environment } from '../../environments/environment';
import { Ack } from './party.models';

type Handler = (payload: any) => void;

/**
 * The one socket to the party API (namespace `/party`).
 *
 * socket.io is loaded on first use, not with the app: the home screen and the
 * find screen never need it. Listeners are registered here once and
 * dispatched from `onAny`, so they survive a reconnect without being bound
 * again. socket.io reconnects by itself after a dropped network, but a
 * reconnected socket is in NO room — `onReconnect` is how a room rejoins.
 */
@Injectable({ providedIn: 'root' })
export class PartySocket {
  readonly connected = signal(false);

  private socket: Socket | null = null;
  private connecting: Promise<Socket> | null = null;
  private readonly handlers = new Map<string, Set<Handler>>();
  private readonly reconnectHandlers = new Set<() => void>();

  /** Listen for a server event; returns the function that stops listening. */
  on<T>(event: string, handler: (payload: T) => void): () => void {
    const set = this.handlers.get(event) ?? this.handlers.set(event, new Set()).get(event)!;
    set.add(handler as Handler);
    return () => set.delete(handler as Handler);
  }

  /** Called after the socket comes back from a disconnection — not on the first connect. */
  onReconnect(handler: () => void): () => void {
    this.reconnectHandlers.add(handler);
    return () => this.reconnectHandlers.delete(handler);
  }

  /**
   * Send a message and wait for its ack. Never throws: a message that is not
   * answered in time resolves `{ ok: false, error: 'timeout' }` (or `offline`
   * when the socket is down), which the room shows like any other refusal.
   */
  async request<T = object>(event: string, payload: unknown = {}, timeoutMs = 8000): Promise<Ack<T>> {
    const socket = await this.ensure();
    return new Promise((resolve) => {
      socket.timeout(timeoutMs).emit(event, payload, (error: Error | null, answer: Ack<T>) => {
        resolve(error ? { ok: false, error: socket.connected ? 'timeout' : 'offline' } : answer);
      });
    });
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.connecting = null;
    this.connected.set(false);
  }

  private ensure(): Promise<Socket> {
    if (this.socket) return Promise.resolve(this.socket);
    this.connecting ??= import('socket.io-client').then(({ io }) => {
      const socket = io(`${environment.socketUrl}/party`, {
        reconnection: true,
        reconnectionDelay: 1_000,
        reconnectionDelayMax: 10_000,
      });
      let connectedBefore = false;
      socket.on('connect', () => {
        this.connected.set(true);
        if (connectedBefore) this.reconnectHandlers.forEach((handler) => handler());
        connectedBefore = true;
      });
      socket.on('disconnect', (reason) => {
        this.connected.set(false);
        // socket.io never retries a disconnection the SERVER made (a restart); do it ourselves.
        if (reason === 'io server disconnect') socket.connect();
      });
      socket.onAny((event: string, payload: unknown) => this.handlers.get(event)?.forEach((handler) => handler(payload)));
      // Closing the tab or leaving the site: hang up now, so the others see this
      // person leave at once rather than when the server's heartbeat gives up.
      globalThis.addEventListener?.('pagehide', () => socket.disconnect());
      this.socket = socket;
      return socket;
    });
    return this.connecting;
  }
}
