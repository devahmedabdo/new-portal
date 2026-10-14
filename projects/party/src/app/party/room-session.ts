import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';

import { Identity } from '../core/identity';
import { PartySocket } from './party-socket';
import {
  Ack,
  ActivityEvent,
  Member,
  PartyError,
  PlayerAction,
  RoomView,
  StateEvent,
  VideoEvent,
} from './party.models';
import { PLAYER_FACTORY } from './players/player-factory';
import { PlayerError, PlayerFailure, PlayerStatus, VideoPlayer } from './players/video-player';
import {
  ClockSample,
  clockOffset,
  driftCorrection,
  expectedPosition,
  needsSeek,
  SEEK_TOLERANCE,
  serverNow,
} from './sync';

/** One line of the room's activity: who did what, and where in the video. */
export interface ActivityEntry {
  id: number;
  kind: 'joined' | 'left' | PlayerAction | 'load';
  name: string;
  mine: boolean;
  at: number;
  position?: number;
}

export type SessionStatus = 'idle' | 'connecting' | 'joined' | 'notFound' | 'failed';

const TICK_MS = 500;
/** Every this many ticks, a playing video is checked against where the room says it should be. */
const DRIFT_EVERY = 4;
const ACTIVITY_KEPT = 30;
const CLOCK_SAMPLES = 4;

/**
 * A person's seat in one room: the socket conversation, the room's state, and
 * the player that shows it.
 *
 * The rule everything here follows: the ROOM is the truth, the player only
 * shows it. A person's click does not move their player directly — it moves
 * the room (optimistically, so it feels instant), and the player is then
 * brought to where the room is, exactly as it is when someone else clicks.
 * That one path (`apply`) is why two people pressing at once end in the same
 * place: whatever the server stored last is what every player is brought to.
 *
 * Provided per room page, so leaving the page leaves the room.
 */
@Injectable()
export class RoomSession implements OnDestroy {
  private readonly socket = inject(PartySocket);
  private readonly identity = inject(Identity);
  private readonly createPlayer = inject(PLAYER_FACTORY);

  readonly status = signal<SessionStatus>('idle');
  readonly room = signal<RoomView | null>(null);
  readonly members = signal<Member[]>([]);
  readonly activity = signal<ActivityEntry[]>([]);
  readonly connected = this.socket.connected;

  readonly playerStatus = signal<PlayerStatus | 'none'>('none');
  readonly playerFailure = signal<PlayerFailure | null>(null);
  /** The browser would not start the video without a click — the room shows a "tap to watch". */
  readonly blocked = signal(false);
  readonly muted = signal(false);
  readonly time = signal(0);
  readonly duration = signal(0);

  readonly playing = computed(() => this.room()?.playback.playing ?? false);
  readonly hasVideo = computed(() => !!this.room()?.video);

  private offset = 0;
  private player: VideoPlayer | null = null;
  private host: HTMLElement | null = null;
  private loadedUrl: string | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private ticks = 0;
  private nextActivityId = 1;
  private readonly releases: (() => void)[] = [];
  private code: string | null = null;
  /** Set once the end of the video has been reported, so a stopped player does not report it twice. */
  private endReported = false;

  // ── joining ───────────────────────────────────────────────────────────────

  async join(code: string): Promise<void> {
    this.code = code;
    this.status.set('connecting');
    if (!this.releases.length) this.listen();

    await this.syncClock();
    const ack = await this.socket.request<{ room: RoomView; members: Member[] }>('room:join', {
      code,
      name: this.identity.name(),
      memberId: this.identity.memberId,
    });
    if (!ack.ok) {
      this.status.set(ack.error === 'roomNotFound' ? 'notFound' : 'failed');
      return;
    }
    this.room.set(ack.room);
    this.members.set(ack.members);
    this.status.set('joined');
    this.startTicker();
    await this.syncPlayer();
  }

  /** The element the player lives in — the page hands it over once it has rendered. */
  async attach(host: HTMLElement): Promise<void> {
    this.host = host;
    await this.syncPlayer();
  }

  // ── what this person does ────────────────────────────────────────────────

  togglePlay(): Promise<void> {
    return this.playing() ? this.pause() : this.play();
  }

  play(): Promise<void> {
    return this.act('play', this.player?.currentTime() ?? this.room()?.position ?? 0);
  }

  pause(): Promise<void> {
    return this.act('pause', this.player?.currentTime() ?? 0);
  }

  seek(position: number): Promise<void> {
    return this.act('seek', position);
  }

  /** A new video for everyone. Resolves to the reason it was refused, or null. */
  async load(url: string, title?: string): Promise<PartyError | null> {
    const ack = await this.socket.request<{ room: RoomView }>('player:load', { url, ...(title ? { title } : {}) });
    if (!ack.ok) return ack.error;
    if (ack.room) this.room.set(ack.room);
    this.record('load', this.identity.name(), true);
    await this.syncPlayer();
    return null;
  }

  /** A tap on "tap to watch": the click the browser wanted, so play — with sound — now works. */
  async unblock(): Promise<void> {
    this.muted.set(false);
    this.player?.setMuted(false);
    this.blocked.set(false);
    await this.apply();
  }

  toggleMute(): void {
    this.muted.update((muted) => !muted);
    this.player?.setMuted(this.muted());
  }

  // ── keeping the player on the room ───────────────────────────────────────

  /**
   * Bring the player to where the room is: the right moment, playing or
   * paused. Seeks only when it is more than a second off, so a player already
   * in step is left to play smoothly.
   */
  async apply(): Promise<void> {
    const room = this.room();
    const player = this.player;
    if (!room || !player || this.playerFailure()) return;
    const target = expectedPosition(room.playback, serverNow(this.offset), player.duration());
    if (needsSeek(player.currentTime(), target, SEEK_TOLERANCE)) player.seek(target);

    if (!room.playback.playing) {
      player.setRate?.(1);
      if (player.isPlaying()) player.pause();
      return;
    }
    if (player.isPlaying()) return;
    this.endReported = false;
    let result = await player.play();
    if (result === 'blocked' && !this.muted()) {
      // The browser allows a MUTED video to start on its own: stay in step
      // silently, and let a tap bring the sound back.
      this.muted.set(true);
      player.setMuted(true);
      result = await player.play();
    }
    this.blocked.set(result === 'blocked');
  }

  private async act(action: PlayerAction, position: number): Promise<void> {
    const room = this.room();
    if (!room) return;
    // Optimistically: the room moves for this person at once, then for everyone.
    const playing = action === 'play' ? true : action === 'pause' ? false : room.playback.playing;
    this.room.set({
      ...room,
      playback: { playing, position, updatedAt: new Date(serverNow(this.offset)).toISOString() },
      position,
    });
    this.record(action, this.identity.name(), true, position);
    await this.apply();

    const ack = await this.socket.request<{ room: RoomView }>(`player:${action}`, { position });
    // The room as the server stored it — which, two clicks racing, may be the other one.
    if (ack.ok && ack.room) this.room.set(ack.room);
  }

  private async syncPlayer(): Promise<void> {
    const video = this.room()?.video ?? null;
    if (!this.host) return;
    if (!video) {
      this.dropPlayer();
      return;
    }
    if (video.url !== this.loadedUrl) {
      this.dropPlayer();
      this.loadedUrl = video.url;
      this.playerFailure.set(null);
      this.playerStatus.set('loading');
      const player = this.createPlayer(this.host, video);
      this.player = player;
      player.onStatus((status) => this.onPlayerStatus(status));
      player.setMuted(this.muted());
      try {
        await player.ready;
      } catch (error) {
        if (this.player !== player) return;
        this.playerFailure.set(error instanceof PlayerError ? error.reason : 'cannotPlay');
        this.playerStatus.set('error');
        return;
      }
      if (this.player !== player) return;
    }
    await this.apply();
  }

  private onPlayerStatus(status: PlayerStatus): void {
    this.playerStatus.set(status);
    // The video ran out while the room still says "playing": tell the room, once.
    if (status === 'ended' && this.playing() && !this.endReported) {
      this.endReported = true;
      void this.act('pause', this.player?.duration() || this.player?.currentTime() || 0);
    }
  }

  private dropPlayer(): void {
    this.player?.destroy();
    this.player = null;
    this.loadedUrl = null;
    this.playerStatus.set('none');
    this.blocked.set(false);
    this.time.set(0);
    this.duration.set(0);
  }

  private startTicker(): void {
    if (this.ticker) return;
    this.ticker = setInterval(() => {
      const player = this.player;
      if (!player) return;
      this.time.set(player.currentTime());
      this.duration.set(player.duration());
      if (++this.ticks % DRIFT_EVERY === 0) this.correctDrift();
    }, TICK_MS);
  }

  /**
   * Drift: a stall, a slow decoder or a sleeping tab leaves one screen behind
   * the others. A little drift is closed by playing slightly faster or slower
   * — no jump anyone sees; a lot, by a seek.
   */
  private correctDrift(): void {
    const player = this.player;
    const room = this.room();
    if (!player || !room?.playback.playing || !player.isPlaying()) return;
    const target = expectedPosition(room.playback, serverNow(this.offset), player.duration());
    const correction = driftCorrection(player.currentTime() - target);
    if (correction.seek) player.seek(target);
    player.setRate?.(correction.rate);
  }

  // ── the conversation ──────────────────────────────────────────────────────

  private listen(): void {
    this.releases.push(
      this.socket.on<StateEvent>('player:state', (event) => {
        this.room.set(event.room);
        this.record(event.action, event.by.name, event.by.memberId === this.identity.memberId, event.room.playback.position);
        void this.apply();
      }),
      this.socket.on<VideoEvent>('player:video', (event) => {
        this.room.set(event.room);
        this.record('load', event.by.name, event.by.memberId === this.identity.memberId);
        void this.syncPlayer();
      }),
      this.socket.on<Member[]>('room:members', (members) => this.members.set(members)),
      this.socket.on<ActivityEvent>('room:activity', (event) => this.record(event.type, event.by.name, false)),
      // Back from a dropped connection: in no room any more, and the room may have moved on.
      this.socket.onReconnect(() => {
        if (this.code) void this.join(this.code);
      }),
    );
  }

  /** Measures how far the server's clock is from this one, so "now" means the same moment everywhere. */
  private async syncClock(): Promise<void> {
    const samples: ClockSample[] = [];
    for (let i = 0; i < CLOCK_SAMPLES; i++) {
      const sentAt = Date.now();
      const ack: Ack<{ serverTime: number }> = await this.socket.request('time:sync', {}, 3000);
      if (ack.ok) samples.push({ sentAt, receivedAt: Date.now(), serverTime: ack.serverTime });
    }
    if (samples.length) this.offset = clockOffset(samples);
  }

  private record(kind: ActivityEntry['kind'], name: string, mine: boolean, position?: number): void {
    const entry: ActivityEntry = { id: this.nextActivityId++, kind, name, mine, at: Date.now(), position };
    this.activity.update((entries) => [entry, ...entries].slice(0, ACTIVITY_KEPT));
  }

  ngOnDestroy(): void {
    if (this.ticker) clearInterval(this.ticker);
    this.releases.forEach((release) => release());
    this.dropPlayer();
    if (this.code) void this.socket.request('room:leave', {}, 2000);
  }
}
