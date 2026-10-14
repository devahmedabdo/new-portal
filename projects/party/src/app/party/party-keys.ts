import { FoundIn, PartyError, VideoKind } from './party.models';
import { ActivityEntry } from './room-session';
import { PlayerFailure } from './players/video-player';

/**
 * Every value whose translation key is BUILT at run time (`'party.kinds.' +
 * kind`), listed once — typed against the unions they come from, so a new
 * value cannot be added without the translation check seeing it.
 */
export const PLAYER_FAILURES: readonly PlayerFailure[] = ['cannotPlay', 'notEmbeddable', 'notFound', 'timeout'];
export const SOCKET_ERRORS: readonly PartyError[] = ['invalidMessage', 'roomNotFound', 'notInRoom', 'unsupportedVideo', 'timeout', 'offline'];
export const ACTIVITY_KINDS: readonly ActivityEntry['kind'][] = ['joined', 'left', 'play', 'pause', 'seek', 'load'];
export const VIDEO_KINDS: readonly VideoKind[] = ['file', 'hls', 'youtube'];
export const FOUND_IN: readonly FoundIn[] = ['video', 'meta', 'json-ld', 'embed', 'link', 'script'];
