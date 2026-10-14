import { InjectionToken } from '@angular/core';

import { Html5Player } from './html5-player';
import { PlayerFactory } from './video-player';
import { YoutubePlayer } from './youtube-player';

/** A YouTube video in YouTube's player; a file or a stream in a <video>. */
export const createPlayer: PlayerFactory = (host, video) =>
  video.kind === 'youtube' && video.youtubeId
    ? new YoutubePlayer(host, video.youtubeId)
    : new Html5Player(host, video.url, video.kind === 'hls');

export const PLAYER_FACTORY = new InjectionToken<PlayerFactory>('PLAYER_FACTORY', {
  providedIn: 'root',
  factory: () => createPlayer,
});
