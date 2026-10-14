import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../auth/auth.service';
import { NotificationRow } from '../models/erp.models';
import { NotificationAlertService } from './notification-alert.service';
import { NotificationCenterService } from './notification-center.service';
import { NotificationsApi } from './notifications.api';

/**
 * The live connection's failure modes, which are all silent by design.
 *
 * ## Why these three, and why on a fake socket
 *
 * The bell is deliberately quiet when the socket is down: the inbox is correct
 * without it, so nothing is shown to the user. That is the right product
 * decision and it is also what made the original bug so hard to see — the badge
 * simply stopped moving, and only a page reload or opening the panel (both
 * plain HTTP) ever put a number back.
 *
 * None of this is observable from the outside, so it is pinned here at the seam
 * where socket.io is handed in: `attach()` takes `io` as a parameter, so a fake
 * can capture the options and drive the events without a server.
 */

class FakeSocket {
  readonly handlers = new Map<string, (...args: any[]) => void>();
  /** Everything the client sent — a room join is an emit and nothing else. */
  readonly emitted: string[] = [];
  /** socket.io's own flag, which the service reads before emitting a join. */
  connected = false;
  connectCalls = 0;
  closed = false;

  emit(event: string, ..._args: unknown[]): this {
    this.emitted.push(event);
    return this;
  }

  on(event: string, fn: (...args: any[]) => void): this {
    this.handlers.set(event, fn);
    return this;
  }

  connect(): void {
    this.connectCalls++;
  }

  close(): void {
    this.closed = true;
  }

  fire(event: string, ...args: unknown[]): void {
    // The real socket flips this before it runs the handlers, and the service
    // reads it — a fake that did not would test a state that cannot happen.
    if (event === 'connect') this.connected = true;
    if (event === 'disconnect') this.connected = false;
    this.handlers.get(event)?.(...args);
  }
}

function row(id: string, extra: Partial<NotificationRow> = {}): NotificationRow {
  return {
    _id: id,
    key: 'notifications.stockLow.message',
    style: { icon: 'bell', color: 'warning' },
    isRead: false,
    ...extra,
  } as NotificationRow;
}

function setup(initialToken: string | null = 'token-1') {
  const token = signal<string | null>(initialToken);
  const announced: NotificationRow[] = [];
  let page: { data: NotificationRow[]; unread: number } = { data: [], unread: 0 };

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: AuthService, useValue: { token: token.asReadonly() } },
      { provide: NotificationsApi, useValue: { list: () => of(page) } },
      {
        provide: NotificationAlertService,
        useValue: {
          muted: signal(false),
          announce: (r: NotificationRow) => announced.push(r),
        },
      },
    ],
  });

  const service = TestBed.inject(NotificationCenterService);
  const socket = new FakeSocket();
  let options: any;

  const fakeIo = ((_url: string, opts: any) => {
    options = opts;
    return socket;
  }) as any;

  return {
    service,
    socket,
    token,
    announced,
    serve: (data: NotificationRow[], unread = data.length) => (page = { data, unread }),
    attach: () => {
      (service as any).attach(fakeIo);
      return options;
    },
  };
}

describe('the notification socket survives a rotated token', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /**
   * THE regression.
   *
   * `auth: { token }` is captured once, at `io()` time. Access tokens live 15
   * minutes and rotate on the first 401, so a tab open longer than that held a
   * socket whose handshake credential was stale — and because HTTP self-heals
   * through the interceptor, every fetch kept working while live delivery was
   * dead. A function is re-read on every attempt, which is the whole fix.
   */
  it('reads the token at handshake time, not at construction time', () => {
    const { attach, token } = setup('token-1');
    const options = attach();

    expect(typeof options.auth).toBe('function');

    let handed: any;
    options.auth((data: unknown) => (handed = data));
    expect(handed.token).toBe('token-1');

    // The interceptor rotated it while the tab stayed open.
    token.set('token-2');
    options.auth((data: unknown) => (handed = data));
    expect(handed.token).toBe('token-2');
  });

  /**
   * Pinning `transports: ['websocket']` skips the polling handshake and leaves
   * no fallback, so any proxy or filter that passes HTTP but refuses the
   * `Upgrade` kills live delivery outright — the bell fetches when opened and
   * never moves on its own. Left unset, socket.io polls first and upgrades only
   * where a WebSocket actually survives.
   */
  it('does not pin the transport to websocket-only', () => {
    const { attach } = setup();
    const options = attach();

    expect(options.transports).toBeUndefined();
  });

  /**
   * socket.io retries a network drop on its own but NEVER a close the server
   * initiated — and `disconnect(true)` is exactly what the gateway does to a
   * handshake it will not accept. Without this the bell never went live again.
   */
  it('re-opens a connection the server closed', () => {
    const { attach, socket } = setup();
    attach();

    socket.fire('disconnect', 'io server disconnect');
    expect(socket.connectCalls).toBe(0); // backed off, not immediate

    vi.advanceTimersByTime(2_000);
    expect(socket.connectCalls).toBe(1);
  });

  /** A transport drop is socket.io's own job; reconnecting twice would race. */
  it('leaves a network drop to socket.io', () => {
    const { attach, socket } = setup();
    attach();

    socket.fire('disconnect', 'transport close');
    vi.advanceTimersByTime(10_000);

    expect(socket.connectCalls).toBe(0);
  });

  /**
   * A token the server keeps refusing must not become a reconnect loop, and the
   * commonest server-forced close is the one that follows a logout.
   */
  it('does not retry once the session is gone', () => {
    const { attach, socket, token } = setup();
    attach();

    token.set(null);
    TestBed.tick();

    socket.fire('disconnect', 'io server disconnect');
    vi.advanceTimersByTime(10_000);

    expect(socket.connectCalls).toBe(0);
  });

  /**
   * Logout closes the socket.
   *
   * `AuthService.forceLogout()` router-navigates without reloading, so without
   * this the next person to sign in on a shared shop-floor PC inherits a
   * connection still sitting in the previous user's room — `connect()` would
   * early-return on the live socket and they would receive somebody else's
   * notifications.
   */
  it('closes the socket when the session ends', () => {
    const { attach, socket, service, token } = setup();
    attach();
    service.unread.set(4);

    token.set(null);
    TestBed.tick();

    expect(socket.closed).toBe(true);
    expect(service.live()).toBe(false);
    expect(service.unread()).toBe(0);
    expect(service.rows()).toEqual([]);
  });
});

/**
 * The announcement, which is what the user actually sees and hears.
 *
 * A pushed row and a row found by a re-read must announce identically: the
 * whole complaint was that nothing happened until the panel was opened, and a
 * fix that only works over the socket leaves every PC with a blocked port
 * exactly where it started.
 */
describe('an arriving notification announces itself', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('announces a row pushed over the socket', () => {
    const { attach, socket, announced, service } = setup();
    attach();

    socket.fire('notification:new', row('n1'));

    expect(announced.map((r) => String(r._id))).toEqual(['n1']);
    expect(service.unread()).toBe(1);
  });

  /**
   * The path that makes this work with no socket at all — the offline poll and
   * the tab-focus refresh both land here.
   */
  it('announces a row that only a re-read found', () => {
    const { serve, service, announced } = setup();

    serve([]); // the first page is the seed
    service.refresh();
    expect(announced).toEqual([]);

    serve([row('n1')]);
    service.refresh();

    expect(announced.map((r) => String(r._id))).toEqual(['n1']);
  });

  /**
   * Otherwise every reload replays the whole inbox as a stack of toasts and a
   * burst of chimes — loudest exactly when somebody has just sat down.
   */
  it('never announces the first page', () => {
    const { serve, service, announced } = setup();

    serve([row('n1'), row('n2'), row('n3')]);
    service.refresh();

    expect(announced).toEqual([]);
  });

  /** A row still sitting in the list is not news the second time it is fetched. */
  it('announces a row once, however many times it is fetched', () => {
    const { serve, service, announced } = setup();

    serve([]);
    service.refresh();

    serve([row('n1')]);
    service.refresh();
    service.refresh();
    service.refresh();

    expect(announced.length).toBe(1);
  });

  /** Nor does a push followed by the refresh that push triggers. */
  it('does not announce a pushed row again when the refresh returns it', () => {
    const { attach, socket, serve, service, announced } = setup();
    attach();

    serve([]);
    service.refresh();

    socket.fire('notification:new', row('n1'));
    serve([row('n1')]);
    service.refresh();

    expect(announced.length).toBe(1);
  });

  /** Already read elsewhere: telling somebody news they told us is noise. */
  it('stays quiet about a row that is already read', () => {
    const { serve, service, announced } = setup();

    serve([]);
    service.refresh();

    serve([row('n1', { isRead: true })]);
    service.refresh();

    expect(announced).toEqual([]);
  });
});

/**
 * The offline fallback.
 *
 * While the socket is up this must not run — the service's own note is right
 * that a timer against a number which changes twice a week is waste. While it
 * is down it is the only thing that moves the badge.
 */
describe('the bell keeps moving without a socket', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('polls while the connection is down', () => {
    const { service, serve, announced } = setup();

    serve([]);
    service.start(); // seeds, and starts polling because nothing is live

    serve([row('n1')]);
    vi.advanceTimersByTime(30_000);

    expect(announced.map((r) => String(r._id))).toEqual(['n1']);
  });

  it('stops polling once the socket is live', () => {
    const { service, serve, attach, socket, announced } = setup();

    serve([]);
    service.start();
    attach();

    socket.fire('connect');
    TestBed.tick();

    serve([row('n1')]);
    vi.advanceTimersByTime(120_000);

    // The connect handler's own refresh is the only re-read, and it ran before
    // the new row existed — so nothing was polled and nothing was announced.
    expect(announced).toEqual([]);
  });
});

/**
 * Entering the shell reads the inbox ONCE.
 *
 * Two justified calls used to collide. `start()` reads immediately, so a
 * factory whose websocket port a switch has closed still gets a correct bell;
 * and the socket's `connect` handler read on every connect, because a
 * RE-connection means pushes were missed while it was down. On the very first
 * connect there is no such gap — `start()` read moments earlier — so opening
 * the layout fetched the inbox twice, milliseconds apart, every single time.
 */
describe('the inbox is read once on entering the shell', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function counting(failFirst = false) {
    const token = signal<string | null>('token-1');
    let calls = 0;

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthService, useValue: { token: token.asReadonly() } },
        {
          provide: NotificationsApi,
          useValue: {
            list: () => {
              calls++;
              return failFirst && calls === 1
                ? throwError(() => new Error('offline'))
                : of({ data: [], unread: 0 });
            },
          },
        },
        {
          provide: NotificationAlertService,
          useValue: { muted: signal(false), announce: () => undefined },
        },
      ],
    });

    const service = TestBed.inject(NotificationCenterService);
    const socket = new FakeSocket();
    return {
      service,
      socket,
      reads: () => calls,
      attach: () => (service as any).attach((() => socket) as any),
    };
  }

  it('reads once for start plus the first connect', () => {
    const { service, socket, attach, reads } = counting();

    service.start();
    expect(reads()).toBe(1);

    attach();
    socket.fire('connect');

    // The bug: this used to be 2.
    expect(reads()).toBe(1);
  });

  it('still re-reads on a RE-connect, which is what that call is for', () => {
    const { service, socket, attach, reads } = counting();

    service.start();
    attach();
    socket.fire('connect');
    expect(reads()).toBe(1);

    // Pushes may have been missed while it was down.
    socket.fire('disconnect', 'transport close');
    socket.fire('connect');
    expect(reads()).toBe(2);
  });

  it('reads on the first connect when the initial read FAILED', () => {
    // The safety net that made the unconditional call defensible: if `start()`
    // could not reach the server, the socket coming up is the next chance to be
    // correct, and it is taken.
    const { service, socket, attach, reads } = counting(true);

    service.start();
    expect(reads()).toBe(1);

    attach();
    socket.fire('connect');
    expect(reads()).toBe(2);
  });

  it('treats the next session as a first connect, not a reconnect', () => {
    const { service, socket, attach, reads } = counting();

    service.start();
    attach();
    socket.fire('connect');
    expect(reads()).toBe(1);

    // Somebody signs out on a shared shop-floor PC.
    service.stop();

    service.start();
    expect(reads()).toBe(2);
    attach();
    socket.fire('connect');
    // Not 3: this is a fresh session's first connect.
    expect(reads()).toBe(2);
  });
});

/**
 * Riding the one socket — `listen` and `join`.
 *
 * The weighbridge receives the scale over this same connection, because section
 * 27 allows exactly one. Every failure mode of that arrangement is SILENT: a
 * handler bound to a socket that was replaced, a room the server dropped on a
 * reconnect, a rider registered while the client library was still importing.
 * In all three the screen stays connected and healthy and simply never updates,
 * which is the shape of failure nobody reports as a bug — they report that the
 * weighbridge is broken.
 */
describe('a second concern can ride the one socket', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /**
   * THE ordering trap.
   *
   * `attach` happens after a dynamic `import()`, so a screen constructed in the
   * meantime registers against `this.socket === null`. Binding only in `listen`
   * would leave that screen permanently deaf — and it is the common case, not a
   * race: the gate screen is what triggers the import in the first place.
   */
  it('delivers to a rider that registered before the socket existed', () => {
    const { service, socket, attach } = setup();

    const seen: unknown[] = [];
    service.listen('device:reading', (payload) => seen.push(payload));

    attach();
    socket.fire('device:reading', { deviceId: 'a', payload: { value: 12 } });

    expect(seen).toEqual([{ deviceId: 'a', payload: { value: 12 } }]);
  });

  it('delivers to a rider that registered after it', () => {
    const { service, socket, attach } = setup();
    attach();

    const seen: unknown[] = [];
    service.listen('device:reading', (payload) => seen.push(payload));
    socket.fire('device:reading', { deviceId: 'b' });

    expect(seen).toEqual([{ deviceId: 'b' }]);
  });

  /**
   * Two screens, one event each — not one screen twice.
   *
   * The gate board and a capture modal opened on top of it both listen. Binding
   * the socket once per rider rather than once per EVENT would hand the same
   * reading to every rider as many times as there are riders.
   */
  it('gives each rider the event exactly once', () => {
    const { service, socket, attach } = setup();
    attach();

    const first: unknown[] = [];
    const second: unknown[] = [];
    service.listen('device:reading', (p) => first.push(p));
    service.listen('device:reading', (p) => second.push(p));

    socket.fire('device:reading', { deviceId: 'c' });

    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
  });

  it('stops delivering once a rider releases', () => {
    const { service, socket, attach } = setup();
    attach();

    const seen: unknown[] = [];
    const release = service.listen('device:reading', (p) => seen.push(p));
    socket.fire('device:reading', { deviceId: 'd' });
    release();
    socket.fire('device:reading', { deviceId: 'e' });

    expect(seen).toHaveLength(1);
  });

  /**
   * A throwing rider must not take the others down with it.
   *
   * These are foreign callbacks running inside a socket.io handler. One that
   * throws would otherwise stop every rider registered after it from being
   * told, for as long as the page is open.
   */
  it('keeps delivering after one rider throws', () => {
    const { service, socket, attach } = setup();
    attach();

    const seen: unknown[] = [];
    service.listen('device:reading', () => {
      throw new Error('a screen with a bug in it');
    });
    service.listen('device:reading', (p) => seen.push(p));

    expect(() => socket.fire('device:reading', { deviceId: 'f' })).not.toThrow();
    expect(seen).toHaveLength(1);
  });

  /**
   * The room is joined on CONNECT, not when the screen asks.
   *
   * `join` is called while the socket is still connecting, so emitting only
   * there would ask a socket that cannot yet carry it — and the screen would
   * sit in no room at all, receiving nothing, with everything looking fine.
   */
  it('joins the room when the connection comes up', () => {
    const { service, socket, attach } = setup();

    service.join('devices:watch', 'devices:unwatch');
    attach();
    expect(socket.emitted).not.toContain('devices:watch');

    socket.fire('connect');
    expect(socket.emitted).toContain('devices:watch');
  });

  /**
   * THE reconnect regression.
   *
   * Room membership lives on the server and dies with the connection. A
   * reconnect that did not re-join leaves the gate screen connected, green and
   * silent — the scale simply stops updating and nothing anywhere says why.
   */
  it('re-joins the room on every reconnect', () => {
    const { service, socket, attach } = setup();
    attach();

    service.join('devices:watch', 'devices:unwatch');
    socket.fire('connect');
    socket.fire('disconnect', 'transport close');
    socket.fire('connect');

    const joins = socket.emitted.filter((e) => e === 'devices:watch');
    expect(joins).toHaveLength(2);
  });

  /**
   * Reference counted, because the modal opens ON TOP of the board.
   *
   * Both watch. Closing the modal must not take the board's readings away, so
   * the leave is emitted only when the last holder lets go.
   */
  it('leaves only when the last watcher releases', () => {
    const { service, socket, attach } = setup();
    attach();

    const releaseBoard = service.join('devices:watch', 'devices:unwatch');
    const releaseModal = service.join('devices:watch', 'devices:unwatch');
    socket.fire('connect');

    releaseModal();
    expect(socket.emitted).not.toContain('devices:unwatch');

    releaseBoard();
    expect(socket.emitted).toContain('devices:unwatch');
  });

  /**
   * A screen opened on a connection that is ALREADY up.
   *
   * The commonest case in practice — somebody navigates to the weighbridge in
   * a session that has been open all morning — and the one the connect handler
   * cannot serve, because no further `connect` will fire. It is the whole
   * reason `join` emits at all.
   */
  it('joins immediately when the connection is already up', () => {
    const { service, socket, attach } = setup();
    attach();
    socket.fire('connect');

    service.join('devices:watch', 'devices:unwatch');

    expect(socket.emitted.filter((e) => e === 'devices:watch')).toHaveLength(1);
  });

  it('asks the server to join once however many screens are watching', () => {
    const { service, socket, attach } = setup();
    attach();

    service.join('devices:watch', 'devices:unwatch');
    service.join('devices:watch', 'devices:unwatch');
    socket.fire('connect');

    expect(socket.emitted.filter((e) => e === 'devices:watch')).toHaveLength(1);
  });

  /**
   * A rider outlives the session, because a screen outlives a token.
   *
   * `stop()` throws the socket away; the next login builds a new one. Clearing
   * the riders or the rooms there would leave a still-open gate screen bound to
   * a socket that no longer exists — connected, in no room, permanently deaf.
   */
  it('rebinds riders and rooms on the session after a stop', () => {
    const { service, socket, attach, token } = setup();

    const seen: unknown[] = [];
    service.listen('device:reading', (p) => seen.push(p));
    service.join('devices:watch', 'devices:unwatch');
    attach();
    socket.fire('connect');

    // The session ends and another begins on the same page.
    service.stop();
    token.set('token-2');

    const second = attach();
    void second;
    socket.fire('connect');
    socket.fire('device:reading', { deviceId: 'g' });

    expect(seen).toEqual([{ deviceId: 'g' }]);
    expect(socket.emitted.filter((e) => e === 'devices:watch')).toHaveLength(2);
  });
});
