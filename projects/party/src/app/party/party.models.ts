/**
 * The party API's shapes — `apps/party` on the backend (port 5004). REST opens
 * and looks up a room and reads a page for videos; everything that happens in
 * a room goes over the socket (namespace `/party`). See the app's FRONTEND.md.
 */

/** What a room's player can play: a video file, an HLS stream, or a YouTube video. */
export type VideoKind = 'file' | 'hls' | 'youtube';

export interface VideoSource {
  url: string;
  kind: VideoKind;
  /** Only for `youtube`. */
  youtubeId?: string;
  title?: string;
}

/**
 * Where the room's video stands: at `updatedAt` (server time) it was at
 * `position` seconds, playing or paused. Where it is NOW follows from that —
 * `party/sync.ts`.
 */
export interface Playback {
  playing: boolean;
  position: number;
  updatedAt: string;
}

export interface RoomView {
  code: string;
  name: string;
  hostName: string;
  video: VideoSource | null;
  playback: Playback;
  /** `playback` carried forward to `serverTime`. */
  position: number;
  serverTime: string;
  createdAt: string;
}

export interface Member {
  memberId: string;
  name: string;
}

export type PlayerAction = 'play' | 'pause' | 'seek';

/** Someone else acted on the room's video. */
export interface StateEvent {
  action: PlayerAction;
  room: RoomView;
  by: Member;
}

/** Someone loaded a new video for everyone. */
export interface VideoEvent {
  room: RoomView;
  by: Member;
}

export interface ActivityEvent {
  type: 'joined' | 'left';
  by: Member;
  at: string;
}

/** The socket's answer to a message: `{ ok: true, … }`, or `{ ok: false, error }`. */
export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: PartyError };
export type PartyError = 'invalidMessage' | 'roomNotFound' | 'notInRoom' | 'unsupportedVideo' | 'timeout' | 'offline';

export type FoundIn = 'video' | 'meta' | 'json-ld' | 'embed' | 'link' | 'script';

export interface FoundVideo extends VideoSource {
  foundIn: FoundIn;
  poster?: string;
}

export interface ExtractResult {
  pageUrl: string;
  title: string | null;
  videos: FoundVideo[];
}
