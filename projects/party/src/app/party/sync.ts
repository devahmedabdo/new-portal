import { Playback } from './party.models';

/**
 * The arithmetic that keeps every screen in a room on the same frame — pure,
 * so it is tested without a browser, a socket or a video.
 *
 * The server keeps ONE fact per room: at `updatedAt` (its clock) the video was
 * at `position`, playing or paused. A player works out where the video should
 * be NOW from that fact and the server's clock — which it estimates from its
 * own, corrected by the measured offset (`clockOffset`). Two players far apart
 * thus agree without either ever telling the other its position.
 */

/**
 * Further apart than this when the room CHANGES — a play, a pause, a seek —
 * and the player seeks to the exact moment. One seek at the instant everyone
 * acts is invisible, and anything looser leaves a network's latency (a few
 * hundred ms over the internet) between two screens for the rest of the film.
 */
export const SEEK_TOLERANCE = 0.25;
/** Drift this large while everyone is playing — a stall, a sleeping tab — and only a seek will catch it up. */
export const DRIFT_TOLERANCE = 1.5;
/** Drift above this (and below `DRIFT_TOLERANCE`) is closed by playing a little faster or slower, not by jumping. */
export const NUDGE_TOLERANCE = 0.15;
/** How much faster or slower a nudged player runs — too little to hear, enough to close half a second in ten. */
export const NUDGE_RATE = 0.05;

/**
 * What to do about a playing player `drift` seconds AHEAD (positive) or behind
 * (negative) of the room: nothing, a gentle change of speed, or a seek.
 */
export function driftCorrection(drift: number): { seek: boolean; rate: number } {
  const size = Math.abs(drift);
  if (size > DRIFT_TOLERANCE) return { seek: true, rate: 1 };
  if (size > NUDGE_TOLERANCE) return { seek: false, rate: drift > 0 ? 1 - NUDGE_RATE : 1 + NUDGE_RATE };
  return { seek: false, rate: 1 };
}

export interface ClockSample {
  /** Local `Date.now()` when the ping left. */
  sentAt: number;
  /** Local `Date.now()` when its answer arrived. */
  receivedAt: number;
  /** The server's `Date.now()` in the answer. */
  serverTime: number;
}

/**
 * How far the server's clock is ahead of this one, in ms. The server read its
 * clock somewhere during the round trip; the midpoint is the best guess, and
 * the sample with the SHORTEST round trip is the one whose midpoint is least
 * wrong — a slow answer says little about when it was written.
 */
export function clockOffset(samples: readonly ClockSample[]): number {
  if (!samples.length) return 0;
  const best = [...samples].sort((a, b) => a.receivedAt - a.sentAt - (b.receivedAt - b.sentAt))[0];
  return best.serverTime - (best.sentAt + best.receivedAt) / 2;
}

/** The server's clock now, as estimated from ours. */
export const serverNow = (offset: number, now: number = Date.now()): number => now + offset;

/**
 * Where the video should be at `serverTime` (ms): paused, where it stopped;
 * playing, that plus the seconds since. Held inside the video when its length
 * is known — a room left playing overnight is at the end, not past it.
 */
export function expectedPosition(playback: Playback, serverTime: number, duration?: number): number {
  let position = playback.position;
  if (playback.playing) position += Math.max(0, (serverTime - Date.parse(playback.updatedAt)) / 1000);
  if (duration && Number.isFinite(duration) && duration > 0) position = Math.min(position, duration);
  return Math.max(0, position);
}

/** True when the player is far enough from where it should be that only a seek will do. */
export const needsSeek = (current: number, target: number, tolerance: number): boolean =>
  !Number.isFinite(current) || Math.abs(current - target) > tolerance;

/** `1:05`, `12:40`, `1:02:03` — the clock under a video. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** The server's code alphabet: no 0/O, 1/I/L. Mirrors `apps/party/src/rooms/room-code.ts`. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** A code as typed — upper-cased, spaces and dashes dropped — or null when it cannot be one. */
export function normalizeRoomCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  if (code.length !== 6 || [...code].some((char) => !ROOM_CODE_ALPHABET.includes(char))) return null;
  return code;
}
