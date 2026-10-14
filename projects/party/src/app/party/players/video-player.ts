/**
 * One video player, whatever is behind it — a <video> element or YouTube's
 * embedded player. The room drives it; it never decides anything itself.
 *
 * Neither player shows its own controls: the room draws one control bar for
 * both, and a click on the picture goes to the room too. So every play, pause
 * and seek a person makes is the ROOM's to send to everyone, and the player
 * never has to guess whether a pause was the user's or its own.
 */
export type PlayerStatus = 'loading' | 'ready' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error';

/** Why a video could not be shown — each says something different to the person watching. */
export type PlayerFailure = 'cannotPlay' | 'notEmbeddable' | 'notFound' | 'timeout';

export class PlayerError extends Error {
  constructor(readonly reason: PlayerFailure) {
    super(reason);
  }
}

export interface VideoPlayer {
  /** Resolves when the player takes commands; rejects with a `PlayerError` when the video cannot be loaded. */
  readonly ready: Promise<void>;
  /**
   * Starts playing. `blocked` when the browser refuses to play without a click
   * (autoplay policy) — the room then tries again muted, and asks for a tap.
   */
  play(): Promise<'playing' | 'blocked'>;
  pause(): void;
  seek(seconds: number): void;
  currentTime(): number;
  /** Seconds, or 0 while unknown (a live stream, metadata not yet loaded). */
  duration(): number;
  isPlaying(): boolean;
  setMuted(muted: boolean): void;
  /**
   * Plays a little faster or slower to catch up with the room without a jump.
   * Optional: YouTube offers only coarse steps (0.75, 1.25…), so its player
   * leaves this out and is corrected by seeking alone.
   */
  setRate?(rate: number): void;
  onStatus(handler: (status: PlayerStatus) => void): void;
  destroy(): void;
}

/** How long a video may take to start loading before it is reported as unreachable. */
export const LOAD_TIMEOUT_MS = 20_000;

/** Makes the player for a video inside `host` — a token, so a spec can hand the room a fake one. */
export type PlayerFactory = (host: HTMLElement, video: { url: string; kind: 'file' | 'hls' | 'youtube'; youtubeId?: string }) => VideoPlayer;
