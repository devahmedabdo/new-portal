import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Identity } from '../core/identity';
import { PartySocket } from './party-socket';
import { Ack, RoomView } from './party.models';
import { PLAYER_FACTORY } from './players/player-factory';
import { PlayerStatus, VideoPlayer } from './players/video-player';
import { RoomSession } from './room-session';

/**
 * The room is the truth and the player only shows it. These drive a session
 * with a fake socket and a fake player and check that every way the room can
 * move — someone else's click, this person's click, a new video, a dropped
 * connection, a browser that will not autoplay — brings the player to the
 * same place.
 */

class FakeSocket {
  readonly connected = signal(true);
  readonly sent: { event: string; payload: any }[] = [];
  answers: Record<string, (payload: any) => Ack<any>> = {};
  private readonly handlers = new Map<string, Set<(payload: any) => void>>();
  private readonly reconnects = new Set<() => void>();

  on(event: string, handler: (payload: any) => void) {
    const set = this.handlers.get(event) ?? this.handlers.set(event, new Set()).get(event)!;
    set.add(handler);
    return () => set.delete(handler);
  }
  onReconnect(handler: () => void) {
    this.reconnects.add(handler);
    return () => this.reconnects.delete(handler);
  }
  async request(event: string, payload: any = {}): Promise<Ack<any>> {
    this.sent.push({ event, payload });
    return this.answers[event]?.(payload) ?? { ok: true };
  }
  /** The server sends an event to this socket. */
  push(event: string, payload: unknown) {
    this.handlers.get(event)?.forEach((handler) => handler(payload));
  }
  reconnect() {
    this.reconnects.forEach((handler) => handler());
  }
  events(name: string) {
    return this.sent.filter((message) => message.event === name);
  }
}

class FakePlayer implements VideoPlayer {
  ready = Promise.resolve();
  time = 0;
  playing = false;
  muted = false;
  rate = 1;
  /** Like a browser's autoplay policy: refuses to start with sound until a click. */
  refuseWithSound = false;
  refuseAlways = false;
  calls: string[] = [];
  status: ((status: PlayerStatus) => void) | null = null;

  async play() {
    this.calls.push('play');
    if (this.refuseAlways || (this.refuseWithSound && !this.muted)) return 'blocked' as const;
    this.playing = true;
    return 'playing' as const;
  }
  pause() {
    this.calls.push('pause');
    this.playing = false;
  }
  seek(seconds: number) {
    this.calls.push(`seek:${Math.round(seconds)}`);
    this.time = seconds;
  }
  currentTime() {
    return this.time;
  }
  duration() {
    return 600;
  }
  isPlaying() {
    return this.playing;
  }
  setMuted(muted: boolean) {
    this.muted = muted;
  }
  setRate(rate: number) {
    this.rate = rate;
  }
  onStatus(handler: (status: PlayerStatus) => void) {
    this.status = handler;
  }
  destroy() {
    this.calls.push('destroy');
  }
}

const NOW = Date.now();
const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

function room(overrides: Partial<RoomView> = {}): RoomView {
  return {
    code: 'AB3K9Q',
    name: 'Friday',
    hostName: 'Sara',
    video: { url: 'https://cdn.example.com/film.mp4', kind: 'file' },
    playback: { playing: false, position: 120, updatedAt: iso(0) },
    position: 120,
    serverTime: iso(0),
    createdAt: iso(-60_000),
    ...overrides,
  };
}

describe('a seat in a room', () => {
  let socket: FakeSocket;
  let players: FakePlayer[];
  let session: RoomSession;
  let host: HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    socket = new FakeSocket();
    socket.answers['time:sync'] = () => ({ ok: true, serverTime: Date.now() });
    socket.answers['room:join'] = () => ({ ok: true, room: room(), members: [{ memberId: 'me', name: 'Ahmed' }] });
    players = [];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        RoomSession,
        { provide: PartySocket, useValue: socket },
        { provide: Identity, useValue: { name: signal('Ahmed'), memberId: 'me' } },
        {
          provide: PLAYER_FACTORY,
          useValue: () => {
            const player = new FakePlayer();
            players.push(player);
            return player;
          },
        },
      ],
    });
    session = TestBed.inject(RoomSession);
    host = document.createElement('div');
  });

  afterEach(() => {
    session.ngOnDestroy();
    vi.useRealTimers();
  });

  async function joined() {
    await session.join('AB3K9Q');
    await session.attach(host);
    return players[0];
  }

  it('measures the clock, then joins with its name and member id', async () => {
    await session.join('AB3K9Q');
    const names = socket.sent.map((message) => message.event);
    expect(names.slice(0, 4)).toEqual(['time:sync', 'time:sync', 'time:sync', 'time:sync']);
    expect(socket.events('room:join')[0].payload).toEqual({ code: 'AB3K9Q', name: 'Ahmed', memberId: 'me' });
    expect(session.status()).toBe('joined');
    expect(session.members()).toHaveLength(1);
  });

  it('says so when the code names no room', async () => {
    socket.answers['room:join'] = () => ({ ok: false, error: 'roomNotFound' });
    await session.join('ZZZZZZ');
    expect(session.status()).toBe('notFound');
  });

  it('opens the room’s video where the room is, paused', async () => {
    const player = await joined();
    expect(player.calls).toEqual(['seek:120']);
    expect(player.playing).toBe(false);
  });

  it('plays when someone else plays — from where the video is NOW, not where they pressed', async () => {
    const player = await joined();
    // Sara pressed play at 120s, five seconds ago (server time).
    socket.push('player:state', {
      action: 'play',
      room: room({ playback: { playing: true, position: 120, updatedAt: iso(-5_000) } }),
      by: { memberId: 'sara', name: 'Sara' },
    });
    await vi.waitFor(() => expect(player.playing).toBe(true));
    expect(player.time).toBeCloseTo(125, 0);
    expect(session.activity()[0]).toMatchObject({ kind: 'play', name: 'Sara', mine: false });
  });

  it('leaves a player that is already in step alone — no needless seek', async () => {
    const player = await joined();
    player.calls = [];
    player.time = 120.1;
    socket.push('player:state', { action: 'pause', room: room(), by: { memberId: 'sara', name: 'Sara' } });
    await vi.waitFor(() => expect(session.activity()).toHaveLength(1));
    expect(player.calls).not.toContain('seek:120');
  });

  it('lands on the exact frame someone paused at — even a fraction of a second off', async () => {
    const player = await joined();
    player.playing = true;
    player.time = 121.7; // 0.6 s ahead, as a screen the play message reached first would be
    socket.push('player:state', { action: 'pause', room: room(), by: { memberId: 'sara', name: 'Sara' } });
    await vi.waitFor(() => expect(player.playing).toBe(false));
    expect(player.time).toBe(120);
  });

  it('closes a small drift by playing slightly faster or slower, and a large one by seeking', async () => {
    const player = await joined();
    socket.push('player:state', { action: 'play', room: room({ playback: { playing: true, position: 120, updatedAt: iso(0) } }), by: { memberId: 'sara', name: 'Sara' } });
    await vi.waitFor(() => expect(player.playing).toBe(true));
    const drift = () => (session as unknown as { correctDrift(): void }).correctDrift();

    player.time = 120.5; // half a second ahead
    drift();
    expect(player.rate).toBe(0.95);
    expect(player.time).toBe(120.5);

    player.time = 119.6; // behind
    drift();
    expect(player.rate).toBe(1.05);

    player.time = 120.05; // caught up
    drift();
    expect(player.rate).toBe(1);

    player.time = 117; // three seconds behind: a jump — to where the room is NOW (the clock has moved on a little)
    drift();
    expect(Math.abs(player.time - 120)).toBeLessThan(0.2);
  });

  it('pauses when someone else pauses', async () => {
    const player = await joined();
    player.playing = true;
    socket.push('player:state', { action: 'pause', room: room({ playback: { playing: false, position: 300, updatedAt: iso(0) } }), by: { memberId: 'sara', name: 'Sara' } });
    await vi.waitFor(() => expect(player.playing).toBe(false));
    expect(player.time).toBe(300);
  });

  it('plays at once for this person, and tells the room where they pressed', async () => {
    const player = await joined();
    player.time = 130;
    await session.togglePlay();
    expect(player.playing).toBe(true);
    expect(session.playing()).toBe(true);
    expect(socket.events('player:play')[0].payload).toEqual({ position: 130 });
    expect(session.activity()[0]).toMatchObject({ kind: 'play', mine: true });
  });

  it('seeks for everyone from the bar', async () => {
    const player = await joined();
    await session.seek(450);
    expect(player.time).toBe(450);
    expect(socket.events('player:seek')[0].payload).toEqual({ position: 450 });
  });

  it('starts muted when the browser will not autoplay with sound, and unmutes on a tap', async () => {
    const player = await joined();
    player.refuseWithSound = true;
    socket.push('player:state', { action: 'play', room: room({ playback: { playing: true, position: 120, updatedAt: iso(0) } }), by: { memberId: 'sara', name: 'Sara' } });
    await vi.waitFor(() => expect(player.playing).toBe(true));
    expect(session.muted()).toBe(true);
    expect(session.blocked()).toBe(false);

    // The tap is the click the browser wanted.
    player.refuseWithSound = false;
    await session.unblock();
    expect(player.muted).toBe(false);
    expect(session.muted()).toBe(false);
  });

  it('asks for a tap when even a muted start is refused', async () => {
    const player = await joined();
    player.refuseAlways = true;
    socket.push('player:state', { action: 'play', room: room({ playback: { playing: true, position: 120, updatedAt: iso(0) } }), by: { memberId: 'sara', name: 'Sara' } });
    await vi.waitFor(() => expect(session.blocked()).toBe(true));
  });

  it('swaps the player when someone loads a new video', async () => {
    const first = await joined();
    socket.push('player:video', {
      room: room({ video: { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', kind: 'youtube', youtubeId: 'dQw4w9WgXcQ' }, playback: { playing: false, position: 0, updatedAt: iso(0) } }),
      by: { memberId: 'sara', name: 'Sara' },
    });
    await vi.waitFor(() => expect(players).toHaveLength(2));
    expect(first.calls).toContain('destroy');
    expect(session.activity()[0]).toMatchObject({ kind: 'load', name: 'Sara' });
  });

  it('reports a refused video link without touching the player', async () => {
    await joined();
    socket.answers['player:load'] = () => ({ ok: false, error: 'unsupportedVideo' });
    expect(await session.load('not a link')).toBe('unsupportedVideo');
    expect(players).toHaveLength(1);
  });

  it('tells the room once when the video runs out while it is playing', async () => {
    const player = await joined();
    await session.play();
    player.status!('ended');
    player.status!('ended');
    await vi.waitFor(() => expect(socket.events('player:pause')).toHaveLength(1));
    expect(socket.events('player:pause')[0].payload).toEqual({ position: 600 });
  });

  it('joins again after a dropped connection — a reconnected socket is in no room', async () => {
    await joined();
    socket.reconnect();
    await vi.waitFor(() => expect(socket.events('room:join')).toHaveLength(2));
  });

  it('leaves the room when the page goes', async () => {
    await joined();
    session.ngOnDestroy();
    expect(socket.events('room:leave')).toHaveLength(1);
    expect(players[0].calls).toContain('destroy');
  });
});
