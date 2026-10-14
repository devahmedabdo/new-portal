import {
  DestroyRef,
  Injectable,
  computed,
  effect,
  inject,
  isDevMode,
  signal,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Socket } from 'socket.io-client';

import { environment } from '../../../environments/environment';
import { NotificationRow } from '../models/erp.models';
import { NotificationAlertService } from './notification-alert.service';
import { NotificationsApi } from './notifications.api';
import { AuthService } from '../auth/auth.service';

/** The one event the server pushes. See `WebSocketNotificationChannel`. */
const NOTIFICATION_EVENT = 'notification:new';

/** How many rows one page of the bell panel holds. */
const PANEL_SIZE = 12;

/**
 * The most the panel will ever hold, however many times "load more" is pressed.
 *
 * A bell is a window on the newest work, and a dropdown holding two hundred rows
 * is a screen someone opened by accident. Past this the answer is the
 * notification centre, which pages, filters and searches. It also keeps every
 * refresh inside the server's own 50-row cap on a page.
 */
const PANEL_MAX = 48;

/**
 * How long to wait before re-opening a connection the SERVER closed, and the
 * ceiling that backoff climbs to.
 *
 * socket.io retries a network drop on its own but never a server-forced close,
 * so this is the only thing standing between a rejected handshake and a bell
 * that is quietly dead for the rest of the page's life.
 */
const RECONNECT_BASE_MS = 2_000;
const RECONNECT_MAX_MS = 60_000;

/**
 * How often to re-read the inbox while the live connection is DOWN.
 *
 * This is not the poll the class note argues against. That objection was to
 * polling INSTEAD of a socket — a request every thirty seconds, for ever, for a
 * number that changes twice a week. This runs only while the socket is not
 * live, and stops the moment it is: a factory whose websocket port is blocked
 * gets a bell that still moves, and one whose socket works pays nothing.
 */
const OFFLINE_POLL_MS = 30_000;

/** How many notification ids to remember before trimming. See `forgetOldIds`. */
const SEEN_LIMIT = 200;

/**
 * The application's single notification connection and its state.
 *
 * ## One socket for the whole app — section 27
 *
 * `providedIn: 'root'`, so there is exactly one of these however many
 * components read it. A component that opened its own connection would mean a
 * factory PC with six tabs holding six sockets, each getting every notification
 * and each incrementing a different count.
 *
 * Components read the SIGNALS. They never subscribe to the socket, never call
 * the API for the count, and never hold their own copy of the unread number —
 * which is what makes section 28 true: a production notification updates the
 * bell while somebody is deep in inventory, because the bell is reading state
 * that belongs to the shell rather than to a page.
 *
 * ## The socket is an accelerator, never the source of truth
 *
 * Every notification is in the inbox before it is ever pushed — the server
 * stores the row first, deliberately. So this class works perfectly with the
 * socket blocked by a switch: `refresh()` on load and after every action gives
 * a bell that is right whenever you look at it, and the socket only removes the
 * wait.
 *
 * That is why a failed connection is a debug line and not an error: a factory
 * whose websocket port is closed has a working inbox, and telling them
 * otherwise would be alarming and wrong.
 *
 * ## It reconnects, and re-syncs when it does
 *
 * A dropped connection means missed pushes. Reconnecting therefore refetches
 * rather than assuming the in-memory list is still complete — the alternative
 * is a bell that is quietly short by however many notifications arrived while
 * the cable was out.
 */
@Injectable({ providedIn: 'root' })
export class NotificationCenterService {
  private readonly api = inject(NotificationsApi);
  private readonly auth = inject(AuthService);
  private readonly alerts = inject(NotificationAlertService);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  /** The rows the bell panel shows. Newest first. */
  readonly rows = signal<NotificationRow[]>([]);
  readonly unread = signal(0);
  readonly loading = signal(false);
  /** Appending the next page — the list stays on screen while it arrives. */
  readonly loadingMore = signal(false);
  /** How many rows the inbox holds in the current view, for "is there more". */
  readonly total = signal(0);
  /** How many pages of `PANEL_SIZE` are currently loaded. */
  private readonly loadedPages = signal(1);
  /** Whether the live connection is up. The UI may show it; it must not depend on it. */
  readonly live = signal(false);

  /**
   * The work items, which is what a factory inbox is actually for.
   *
   * Derived rather than fetched: the panel already holds the rows, and asking
   * the server a second question to filter a list it just sent would be a round
   * trip for arithmetic.
   */
  readonly actionable = computed(() =>
    this.rows().filter(
      (row: any) =>
        (row.notificationType === 'action_required' ||
          row.notificationType === 'approval_required') &&
        (row.notificationStatus === 'unread' || row.notificationStatus === 'read'),
    ),
  );

  readonly urgent = computed(() =>
    this.rows().filter((row: any) => row.priority === 'urgent' && !row.isRead),
  );

  /**
   * Whether "load more" has anything to fetch.
   *
   * Two conditions, and the second is the one that matters: the inbox may hold
   * five hundred rows, and the panel still stops at `PANEL_MAX`. The centre is
   * where the rest lives.
   */
  readonly hasMore = computed(
    () => this.rows().length < this.total() && this.rows().length < PANEL_MAX,
  );

  private socket: Socket | null = null;
  /** Guards against a second `start()` racing the dynamic import. */
  private connecting = false;

  /**
   * Handlers other services have registered on this connection.
   *
   * The socket is created lazily, closed on logout and re-created on the next
   * login, so a rider cannot simply be handed the instance: it would attach to
   * a socket that is about to be thrown away and then listen to nothing for the
   * rest of the session. Keeping the registry here and replaying it in
   * `attach` means a rider registers once and survives every one of those.
   */
  private readonly riders = new Map<string, Set<(payload: any) => void>>();

  /**
   * Rooms a rider has asked to join, re-emitted on EVERY connect.
   *
   * Room membership lives on the server and is lost with the connection, so a
   * reconnect that did not re-join would leave a gate screen connected, healthy
   * and silent — the worst shape of failure, because nothing looks wrong.
   */
  private readonly joins = new Map<
    string,
    { event: string; payload: unknown; count: number }
  >();
  /**
   * Set once the shell has asked for a connection.
   *
   * A SIGNAL, because two effects below branch on it: as a plain field neither
   * would re-run when `start()` flipped it, so the offline poll would never
   * begin on a session whose socket never came up — exactly the case it exists
   * for.
   */
  private readonly started = signal(false);
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = RECONNECT_BASE_MS;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  /**
   * Ids this session has already shown the user, so a re-read does not
   * re-announce what is merely still there.
   */
  private readonly seen = new Set<string>();
  /** Whether the first page has been recorded. Until it has, nothing announces. */
  private seeded = false;

  /**
   * Whether a read has ever come back, and whether the socket has ever been up.
   *
   * Together they answer the only question the connect handler needs: is this a
   * RE-connect, with a gap of missed pushes to catch up on, or the first one —
   * which `start()` has already read for. Entering the shell fired both, so the
   * inbox was fetched twice a few milliseconds apart, every time.
   */
  private synced = false;
  private everConnected = false;
  private visibilityBound = false;

  constructor() {
    /*
     * The session, watched rather than pushed at us.
     *
     * `AuthService.forceLogout()` clears the token and router-navigates without
     * reloading the page, so nothing tears this down on its own — and calling
     * `stop()` from there is not an option, because this service injects
     * `AuthService` and the reverse edge would be a DI cycle.
     *
     * Watching the token closes both halves. It goes null on logout and the
     * socket is closed, so the next person to sign in on a shared shop-floor PC
     * does not inherit a connection still sitting in the previous user's room —
     * `connect()` would have early-returned on the live socket and left them
     * receiving somebody else's notifications. And it comes BACK on login, which
     * is what reconnects a session that started before there was a token.
     */
    effect(() => {
      const token = this.auth.token();

      if (!token) {
        this.stop();
        return;
      }

      if (this.started()) this.connect();
    });

    /*
     * The fallback, switched by the live flag.
     *
     * While the socket is up nothing polls — the class note is right that a
     * timer against a number which changes twice a week is waste. While it is
     * DOWN the bell would otherwise never move on its own, which is the whole
     * "nothing happens until I open it" complaint: the panel looked broken
     * because the only thing that ever refreshed it was opening the panel.
     */
    effect(() => {
      if (this.live() || !this.started()) this.stopPolling();
      else this.startPolling();
    });
  }

  /**
   * Re-read when the tab comes back to the front.
   *
   * Cheaper and far more responsive than any interval: somebody returning to
   * the ERP after an hour in another window gets a correct bell immediately,
   * and a tab nobody is looking at asks for nothing.
   */
  private watchVisibility(): void {
    if (this.visibilityBound) return;
    this.visibilityBound = true;

    this.document.addEventListener('visibilitychange', () => {
      if (this.document.visibilityState === 'visible' && this.started()) this.refresh();
    });
  }

  private startPolling(): void {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      // A hidden tab is asked nothing; `watchVisibility` covers the return.
      if (this.document.visibilityState !== 'hidden') this.refresh();
    }, OFFLINE_POLL_MS);
  }

  private stopPolling(): void {
    if (!this.pollTimer) return;
    clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  /**
   * Begin: fetch the inbox, then open the live connection.
   *
   * Idempotent — calling it twice does not open a second socket, which matters
   * because the shell may call it on login and again on a route that reloads.
   */
  start(): void {
    this.started.set(true);
    this.watchVisibility();
    this.refresh();
    this.connect();
  }

  /** On logout. The socket must not outlive the session that authorised it. */
  stop(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.reconnectDelay = RECONNECT_BASE_MS;
    this.stopPolling();
    this.socket?.close();
    this.socket = null;
    this.connecting = false;
    /*
     * Neither the riders nor the rooms are cleared here, and that is deliberate.
     *
     * Both count SCREENS, not connections. A room is re-created on the server by
     * the connect handler and a handler is re-bound by `attach`, so a screen
     * that outlives a token — a session refreshed under a page that never
     * navigated — comes back live on its own. Clearing either would leave that
     * screen open, connected and permanently deaf, which is the failure nothing
     * looks wrong in.
     *
     * They are released by the teardown each rider was handed, when the screen
     * that asked is destroyed. A release against a closed socket is a no-op.
     */
    /*
     * Cleared with the rest of the session, not kept as a cache.
     *
     * These ids are "what THIS person has already been shown". Left behind,
     * the next login on a shared shop-floor PC would inherit them — their own
     * first page would be treated as already-seen and announce nothing, and
     * `seeded` would still be true so it would toast the whole inbox instead.
     */
    this.seen.clear();
    this.seeded = false;
    /*
     * The next session's first connect is a FIRST connect, not a reconnect.
     *
     * Left set, the socket coming up for whoever signs in next would be read as
     * "we were disconnected and missed pushes" and fetch on top of the read
     * `start()` had just issued — the same double request, one login later.
     */
    this.synced = false;
    this.everConnected = false;
    // Last: the poll effect reads both, and must see a stopped session.
    this.started.set(false);
    this.live.set(false);
    this.rows.set([]);
    this.unread.set(0);
  }

  /**
   * Which of the panel's two tabs is showing.
   *
   * **Unread by default**, because the bell is answering "what have I not seen"
   * — somebody clicking it has just noticed a number, and the first thing they
   * want is the things that number counts.
   */
  readonly view = signal<'unread' | 'all'>('unread');

  /**
   * Switch tabs and re-read.
   *
   * It FETCHES rather than filtering `rows` locally, and that is the whole
   * point of the tab being here. The panel holds the newest twelve; if those
   * twelve all happen to be read while older unread rows exist, a local filter
   * would show an empty "unread" tab next to a badge saying 5 — the bell
   * contradicting itself, which is worse than no tab at all.
   */
  setView(view: 'unread' | 'all'): void {
    if (this.view() === view) return;
    this.view.set(view);
    // A different view is a different list: it starts at one page again, or the
    // panel would ask the server for four pages of a tab nobody has scrolled.
    this.loadedPages.set(1);
    this.refresh();
  }

  /**
   * One more page, appended.
   *
   * Appended rather than replacing, so the rows somebody is reading do not move
   * under them. Ids are deduped because offset paging shifts when a
   * notification arrives between the two requests — without that, the row that
   * moved from page one to page two would appear twice.
   */
  loadMore(): void {
    if (!this.hasMore() || this.loadingMore()) return;
    this.loadingMore.set(true);

    this.api
      .list({
        page: this.loadedPages() + 1,
        limit: PANEL_SIZE,
        ...(this.view() === 'unread' ? { unreadOnly: true } : {}),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          const seen = new Set(this.rows().map((row) => String(row._id)));
          const fresh = (page.data ?? []).filter((row) => !seen.has(String(row._id)));
          this.rows.set([...this.rows(), ...fresh]);
          this.unread.set(page.unread ?? this.unread());
          this.total.set(page.pagination?.total ?? this.total());
          this.loadedPages.update((loaded) => loaded + 1);
          this.loadingMore.set(false);
        },
        error: () => this.loadingMore.set(false),
      });
  }

  /**
   * Re-read the inbox from the server.
   *
   * The authority. Called on start, on reconnect, on a tab change, and after
   * any action that changes what is unread — because the server's count is the
   * one the bell should show, and a locally decremented number drifts the
   * moment two browser tabs are open.
   */
  refresh(): void {
    this.loading.set(true);

    this.api
      .list({
        // As wide as the panel currently is, so a live update does not collapse
        // a list somebody expanded with "load more".
        limit: Math.min(this.loadedPages() * PANEL_SIZE, PANEL_MAX),
        // The server always returns the whole-inbox `unread` count alongside,
        // so the badge stays right whichever tab is open.
        ...(this.view() === 'unread' ? { unreadOnly: true } : {}),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          const rows = page.data ?? [];
          this.rows.set(rows);
          this.unread.set(page.unread ?? 0);
          this.total.set(page.pagination?.total ?? rows.length);
          this.loading.set(false);
          this.synced = true;
          this.announceArrivals(rows);
        },
        error: () => this.loading.set(false),
      });
  }

  /**
   * Toast and chime for anything in a fetched page that was not there before.
   *
   * ## Why a FETCH announces at all
   *
   * The socket is the fast path, not the only one. A factory PC whose websocket
   * port is closed by a switch — or a session whose handshake the gateway
   * refused — would otherwise get no announcement ever, which is precisely the
   * "nothing happens until I open the bell" failure this exists to close. The
   * poll below and the tab-focus refresh both land here, so the alert follows
   * the notification rather than the transport that carried it.
   *
   * ## The first page is seeded, never announced
   *
   * Otherwise every reload would replay the whole inbox as a stack of toasts —
   * loudest exactly when somebody has just arrived and knows least what is new.
   * The first response only records what was already there.
   *
   * ## Read rows never announce
   *
   * They are things this person has already seen, in another tab or before the
   * reload; a toast for one is the application telling somebody news they told
   * IT a minute ago.
   */
  private announceArrivals(rows: NotificationRow[]): void {
    const seed = !this.seeded;
    this.seeded = true;

    for (const row of rows) {
      const id = String(row._id);
      if (this.seen.has(id)) continue;
      this.seen.add(id);

      if (!seed && !row.isRead) this.alerts.announce(row);
    }

    this.forgetOldIds();
  }

  /**
   * Keep the seen-set from growing without bound.
   *
   * A tab left open on a shop floor for a fortnight would otherwise accumulate
   * an id per notification for ever. The cap is generous next to the twelve
   * rows a page holds, so nothing can fall out and be re-announced.
   */
  private forgetOldIds(): void {
    if (this.seen.size <= SEEN_LIMIT) return;
    const keep = [...this.seen].slice(-PANEL_SIZE * 4);
    this.seen.clear();
    for (const id of keep) this.seen.add(id);
  }

  /**
   * Open the live connection.
   *
   * ## The client library is loaded here, not imported at the top
   *
   * A static import would put `socket.io-client` in the INITIAL bundle, because
   * the bell is in the header and therefore on every page. That is 20 kB the
   * login screen has no use for, and it failed the build's 1 MB budget — which
   * is a budget worth keeping rather than raising. Imported inside the one
   * method that needs it, the shell gets no heavier for having gained live
   * notifications.
   *
   * ## The token goes in the handshake, never in the URL
   *
   * A URL is logged by every proxy between here and the server, and a token in
   * a log is a token somebody can replay. `auth` is where the gateway looks
   * first.
   */
  private connect(): void {
    if (this.socket || this.connecting) return;

    // Nothing to hand the handshake yet. The session effect calls back here the
    // moment a token appears, so this is a wait rather than a giving up.
    if (!this.auth.token()) return;

    this.connecting = true;

    void import('socket.io-client')
      .then(({ io }) => this.attach(io))
      .catch(() => {
        // The chunk could not be fetched. The inbox still works — see the class
        // note — so this is not an error anybody needs to see.
        this.connecting = false;
        this.live.set(false);
      });
  }

  // ── riding the one socket ────────────────────────────────────────────────
  //
  // Section 27 says one connection for the whole app, and it is right: a
  // factory PC with six tabs would otherwise hold six sockets. But the bell is
  // no longer the only thing with something to receive — a weighbridge screen
  // needs the scale — and a second `io()` call anywhere would be that rule
  // broken quietly.
  //
  // So this class stays the ONLY thing that opens a socket, and lends the
  // connection through the two primitives below. What it deliberately does not
  // do is expose the socket itself: a caller holding the instance would attach
  // handlers to a connection this class replaces on the next login.

  /**
   * Receive one server event for as long as the returned function is uncalled.
   *
   * Registering before the socket exists is the NORMAL case, not an edge one:
   * the client library is imported lazily, so a screen constructed during that
   * import would otherwise silently miss everything.
   */
  listen<T>(event: string, handler: (payload: T) => void): () => void {
    let handlers = this.riders.get(event);
    if (!handlers) {
      handlers = new Set();
      this.riders.set(event, handlers);
      // Only the FIRST rider binds the socket; the rest join the set. Binding
      // once per rider would deliver one event twice to a page with two panels.
      this.socket?.on(event, (payload: unknown) => this.dispatch(event, payload));
    }
    handlers.add(handler as (payload: any) => void);

    return () => {
      handlers.delete(handler as (payload: any) => void);
    };
  }

  /**
   * Ask the server to put this connection in a room, and keep it there.
   *
   * Reference counted, because two screens watching the same room must not have
   * the first one closing take the second one's readings away. The leave is
   * emitted only when the last of them lets go.
   */
  join(joinEvent: string, leaveEvent: string, payload?: unknown): () => void {
    // Keyed by event AND payload: two pages watching two different documents
    // join two different rooms through the same event, and must be counted
    // apart — or closing one would take the other's updates away.
    const key =
      payload === undefined ? joinEvent : `${joinEvent}:${JSON.stringify(payload)}`;
    const count = this.joins.get(key)?.count ?? 0;
    this.joins.set(key, { event: joinEvent, payload, count: count + 1 });

    /*
     * Emitted here ONLY on a socket that is already connected.
     *
     * The two paths cover disjoint cases and overlapping them is a real bug:
     * the connect handler joins every room on the way up, so a screen that
     * asked while the socket was still connecting would be joined twice — and
     * a room joined twice is left once, so the FIRST release would take the
     * readings away from the screen still watching.
     *
     * A screen that opens on a live connection gets no further `connect` event,
     * which is why this line exists at all.
     */
    if (count === 0 && this.socket?.connected) this.emitJoin(joinEvent, payload);

    let released = false;
    return () => {
      if (released) return;
      released = true;

      const remaining = (this.joins.get(key)?.count ?? 1) - 1;
      if (remaining > 0) {
        this.joins.set(key, { event: joinEvent, payload, count: remaining });
        return;
      }
      this.joins.delete(key);
      // Only on a live connection: a room on a socket that is down has already
      // ceased to exist, and a buffered leave would be delivered AFTER the
      // reconnect re-joined it for whoever is still watching.
      if (this.socket?.connected) this.emitJoin(leaveEvent, payload);
    };
  }

  /**
   * `emit(event)` for a plain room, `emit(event, payload)` for a keyed one.
   *
   * Kept apart rather than always passing the payload: a server handler that
   * takes no body is not handed `undefined` as its first argument.
   */
  private emitJoin(event: string, payload: unknown): void {
    if (payload === undefined) this.socket?.emit(event);
    else this.socket?.emit(event, payload);
  }

  /**
   * Hand one event to its riders.
   *
   * Each is called inside its own try, because these are foreign callbacks: a
   * throw from one must not stop the next from being told, and must certainly
   * not escape into a socket.io handler — an exception there is an unhandled
   * rejection, and Node's browser counterpart is a dead listener.
   */
  private dispatch(event: string, payload: unknown): void {
    const handlers = this.riders.get(event);
    if (!handlers) return;

    for (const handler of handlers) {
      try {
        handler(payload);
      } catch (error) {
        this.debug(`rider for ${event} threw: ${String(error)}`);
      }
    }
  }

  /** The connection itself, once the client library has arrived. */
  private attach(io: typeof import('socket.io-client').io): void {
    this.connecting = false;
    if (this.socket) return;

    try {
      // `socketUrl`, never `apiUrl`: under TLS the API is proxied at a PATH,
      // and socket.io reads a path as a NAMESPACE — see `environment.type.ts`.
      this.socket = io(`${environment.socketUrl}/erp-notifications`, {
        /*
         * A FUNCTION, not an object, and that distinction is the whole bug.
         *
         * socket.io evaluates this before EVERY connection attempt; an object
         * is captured once, at `io()` time. Access tokens live 15 minutes and
         * rotate on the first 401, so a tab open longer than that holds a
         * socket whose handshake credential is stale. HTTP never notices —
         * `authTokenInterceptor` refreshes and retries, which is why opening
         * the bell always shows the right count — but the next reconnect
         * presented the token this tab STARTED with, the gateway rejected it,
         * and live delivery was dead for the rest of the page's life.
         *
         * Read fresh, the reconnect presents whatever the interceptor last
         * rotated to.
         */
        auth: (cb: (data: Record<string, unknown>) => void) =>
          cb({ token: this.auth.token() ?? '' }),
        /*
         * TRANSPORTS ARE DELIBERATELY NOT PINNED.
         *
         * This used to say `transports: ['websocket']`, which skips socket.io's
         * HTTP long-polling handshake and opens a raw WebSocket immediately.
         * It is one round trip faster and it turns every environment that
         * cannot carry a WebSocket into a total loss of live delivery, with no
         * fallback and no error the user can see.
         *
         * Those environments are ordinary: a transparent HTTP proxy, a captive
         * portal, a corporate filter or a mobile carrier will pass GET and POST
         * on a non-standard port and quietly refuse the `Upgrade` on the same
         * port. The symptom is exactly the one reported — the bell fetches
         * fine when opened, because that is plain HTTP, and never updates on
         * its own, because that is the socket.
         *
         * Left to its default, socket.io connects by polling first and upgrades
         * to a WebSocket only when the path actually allows one. Polling is a
         * little chattier; a bell that never moves is worse.
         */
        // A factory LAN drops a switch occasionally; it comes back.
        reconnection: true,
        reconnectionDelay: 2_000,
        reconnectionDelayMax: 30_000,
      });

      this.socket.on('connect', () => {
        this.live.set(true);
        this.reconnectDelay = RECONNECT_BASE_MS;
        /*
         * Re-sync on a RE-connect, not on the first one.
         *
         * A reconnection means pushes were missed while the socket was down,
         * and trusting the in-memory list afterwards leaves the bell quietly
         * short by however many arrived in the gap. The first connect has no
         * such gap: `start()` issued a read moments earlier and this fired
         * again on top of it, so entering the shell fetched the inbox twice.
         *
         * `!synced` keeps the safety net that was the real reason this ran
         * unconditionally — if that first read failed, the socket coming up is
         * the next chance to be correct, and it is taken.
         */
        if (this.everConnected || !this.synced) this.refresh();
        this.everConnected = true;

        /*
         * Re-join every room a rider is holding.
         *
         * On the FIRST connect this is what actually performs the join — `join`
         * had no socket to emit on — and on every reconnect it is what restores
         * a membership the server dropped with the old connection. Both are the
         * same line because both are "this connection is in no rooms yet".
         */
        for (const held of this.joins.values()) this.emitJoin(held.event, held.payload);
      });

      this.socket.on('disconnect', (reason: string) => {
        this.live.set(false);
        this.debug(`disconnected: ${reason}`);

        /*
         * socket.io retries a network drop on its own, but NEVER a close the
         * server initiated — and `disconnect(true)` is exactly what the gateway
         * does to a handshake it will not accept. Left alone, one rejected
         * token means the bell never goes live again, no matter how long the
         * page stays open.
         *
         * Backed off, and only while there is still a session: a token the
         * server keeps refusing must not become a reconnect loop.
         */
        if (reason === 'io server disconnect') this.scheduleReconnect();
      });

      // A failed connection is not an error the user should see: the inbox
      // works without it, and the poll-free fallback is `refresh()`.
      this.socket.on('connect_error', (error: Error) => {
        this.live.set(false);
        this.debug(`connect_error: ${error?.message ?? error}`);
      });

      this.socket.on(NOTIFICATION_EVENT, (row: NotificationRow) =>
        this.receive(row),
      );

      /*
       * And every event a rider asked for, on the socket that now exists.
       *
       * `listen` binds directly when there is a socket to bind to, so this is
       * for the two cases where there was not: a rider registered during the
       * lazy import, and a rider that outlived a logout — this socket is a NEW
       * instance, and the old one's handlers went with it.
       */
      for (const event of this.riders.keys()) {
        this.socket.on(event, (payload: unknown) => this.dispatch(event, payload));
      }
    } catch {
      this.live.set(false);
    }
  }

  /**
   * Re-open a connection the server closed, with backoff.
   *
   * Guarded on the token because the commonest server-forced close is the one
   * that follows a logout, and retrying there would be a loop against a
   * credential that is gone on purpose.
   */
  private scheduleReconnect(): void {
    if (this.reconnectTimer || !this.auth.token()) return;

    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(delay * 2, RECONNECT_MAX_MS);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.socket || !this.auth.token()) return;
      this.debug('reconnecting after a server-forced close');
      // `auth` is a function, so this handshake reads the CURRENT token.
      this.socket.connect();
    }, delay);
  }

  /**
   * Say what the socket is doing, in development only.
   *
   * Every failure path here is deliberately silent for the user — the inbox is
   * correct without the socket, so an error banner would be alarming and wrong.
   * But silent for the user became silent for whoever had to work out why the
   * badge stopped moving, and the answer was never in the network tab: a
   * rejected handshake looks like a socket that simply closed.
   */
  private debug(message: string): void {
    if (isDevMode()) console.debug(`[notifications] ${message}`);
  }

  /**
   * A pushed notification: prepend it and bump the count.
   *
   * The payload carries the whole row, so nothing is fetched — one event
   * becomes one render rather than fifty list queries across a factory's PCs.
   *
   * De-duplicated by id, because a reconnect can deliver a row `refresh()` has
   * already put in the list, and a bell that counted it twice would be a bell
   * nobody believes.
   */
  private receive(row: NotificationRow): void {
    if (!row?._id) return;

    const existing = this.rows();
    if (existing.some((r) => String(r._id) === String(row._id))) return;

    this.rows.set([row, ...existing].slice(0, PANEL_SIZE));
    if (!row.isRead) this.unread.update((n) => n + 1);

    /*
     * Announce it, and record it as seen in the same breath.
     *
     * The `seen` set is what stops the very next `refresh()` — which the socket
     * itself triggers on reconnect, and which any action triggers — announcing
     * this same row a second time. One event, one toast, one chime, whichever
     * path the row arrived by.
     */
    this.seen.add(String(row._id));
    if (!row.isRead) this.alerts.announce(row);
  }

  // ── actions ──────────────────────────────────────────────────────────────

  /**
   * Mark one read.
   *
   * The row is updated LOCALLY first so the panel responds immediately, then
   * the server's count is refetched — optimism for the thing the user can see,
   * authority for the number they will compare against another tab.
   */
  markRead(id: string): void {
    this.patchLocal(id, { isRead: true, notificationStatus: 'read' });

    this.api
      .markRead(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.refresh(),
        // Put it back: the server refused, so the local guess was wrong.
        error: () => this.refresh(),
      });
  }

  /** "I have dealt with this." A different act from reading it. */
  acknowledge(id: string): void {
    this.patchLocal(id, {
      isRead: true,
      notificationStatus: 'acknowledged',
    });

    this.api
      .acknowledge(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.refresh(),
        error: () => this.refresh(),
      });
  }

  /**
   * Clear the routine noise.
   *
   * The server deliberately does NOT clear anything requiring acknowledgement,
   * so this is safe: the gesture people use to tidy yesterday cannot silently
   * discharge a work item. The refresh brings back whatever survived.
   */
  markAllRead(): void {
    this.api
      .markAllRead()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refresh());
  }

  dismiss(id: string): void {
    this.rows.update((rows) => rows.filter((r) => String(r._id) !== String(id)));

    this.api
      .dismiss(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refresh());
  }

  /**
   * Apply the expected outcome locally, so the panel responds to the click.
   *
   * On the UNREAD tab a row that has just been read no longer belongs, so it is
   * dropped rather than patched: patching would leave it sitting there looking
   * read until the refetch removed it, which reads as a click that did not
   * work. On the "all" tab it stays and simply loses its highlight.
   *
   * Either way the server's answer follows a moment later and is the authority.
   */
  private patchLocal(id: string, patch: Record<string, unknown>): void {
    const leavesTheView = this.view() === 'unread' && patch['isRead'] === true;

    this.rows.update((rows) =>
      leavesTheView
        ? rows.filter((row) => String(row._id) !== String(id))
        : rows.map((row) =>
            String(row._id) === String(id)
              ? ({ ...row, ...patch } as NotificationRow)
              : row,
          ),
    );

    this.unread.update((n) => Math.max(0, n - 1));
  }
}
