import type Hls from 'hls.js';

import { LOAD_TIMEOUT_MS, PlayerError, PlayerStatus, VideoPlayer } from './video-player';

/**
 * A video file or an HLS stream, in a plain <video>.
 *
 * Safari plays HLS natively; everywhere else hls.js does, loaded only when a
 * stream is opened. hls.js fetches the stream with XHR, so it needs the stream
 * to allow other sites (CORS) — a stream that does not is reported as
 * `cannotPlay`, as is a file the browser cannot decode or a site that refuses
 * to be played elsewhere. Nothing is proxied: what plays here is what the
 * viewer's own browser is allowed to fetch.
 */
export class Html5Player implements VideoPlayer {
  readonly ready: Promise<void>;
  private readonly video: HTMLVideoElement;
  private hls: Hls | null = null;
  private readonly handlers: ((status: PlayerStatus) => void)[] = [];
  private destroyed = false;

  constructor(host: HTMLElement, url: string, stream: boolean) {
    const video = document.createElement('video');
    video.className = 'h-full w-full bg-black object-contain';
    video.playsInline = true;
    video.preload = 'auto';
    video.controls = false;
    video.setAttribute('data-party-video', '');
    host.appendChild(video);
    this.video = video;

    const emit = (status: PlayerStatus) => this.handlers.forEach((handler) => handler(status));
    video.addEventListener('playing', () => emit('playing'));
    video.addEventListener('pause', () => emit(video.ended ? 'ended' : 'paused'));
    video.addEventListener('waiting', () => emit('buffering'));
    video.addEventListener('ended', () => emit('ended'));

    this.ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new PlayerError('timeout')), LOAD_TIMEOUT_MS);
      const fail = () => {
        clearTimeout(timer);
        emit('error');
        reject(new PlayerError('cannotPlay'));
      };
      video.addEventListener('loadedmetadata', () => {
        clearTimeout(timer);
        emit('ready');
        resolve();
      }, { once: true });
      video.addEventListener('error', fail, { once: true });

      if (stream && !video.canPlayType('application/vnd.apple.mpegurl')) {
        void import('hls.js').then(({ default: HlsClass }) => {
          if (this.destroyed) return;
          if (!HlsClass.isSupported()) return fail();
          const hls = new HlsClass();
          this.hls = hls;
          hls.on(HlsClass.Events.ERROR, (_event, data) => {
            if (data.fatal) fail();
          });
          hls.loadSource(url);
          hls.attachMedia(video);
        }, fail);
      } else {
        video.src = url;
      }
    });
    // A rejection nobody awaits yet must not surface as an unhandled one.
    this.ready.catch(() => undefined);
  }

  async play(): Promise<'playing' | 'blocked'> {
    try {
      await this.video.play();
      return 'playing';
    } catch (error) {
      if ((error as DOMException)?.name === 'NotAllowedError') return 'blocked';
      throw error;
    }
  }

  pause(): void {
    this.video.pause();
  }

  seek(seconds: number): void {
    this.video.currentTime = Math.max(0, seconds);
  }

  currentTime(): number {
    return this.video.currentTime || 0;
  }

  duration(): number {
    const duration = this.video.duration;
    return Number.isFinite(duration) ? duration : 0;
  }

  isPlaying(): boolean {
    return !this.video.paused && !this.video.ended;
  }

  setMuted(muted: boolean): void {
    this.video.muted = muted;
  }

  setRate(rate: number): void {
    if (this.video.playbackRate !== rate) this.video.playbackRate = rate;
  }

  onStatus(handler: (status: PlayerStatus) => void): void {
    this.handlers.push(handler);
  }

  destroy(): void {
    this.destroyed = true;
    this.handlers.length = 0;
    this.hls?.destroy();
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
    this.video.remove();
  }
}
