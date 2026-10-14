import { LOAD_TIMEOUT_MS, PlayerError, PlayerStatus, VideoPlayer } from './video-player';

/** The slice of YouTube's IFrame API this player uses. */
interface YtPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  mute(): void;
  unMute(): void;
  destroy(): void;
}

interface YtNamespace {
  Player: new (element: HTMLElement, options: Record<string, unknown>) => YtPlayer;
}

declare global {
  interface Window {
    YT?: YtNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

/** YouTube's player states. */
const STATE = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 } as const;

let apiLoading: Promise<YtNamespace> | null = null;

/** YouTube's IFrame API, loaded once for the whole app, the first time a YouTube video opens. */
function loadYouTubeApi(): Promise<YtNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiLoading ??= new Promise<YtNamespace>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT!);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      apiLoading = null;
      reject(new PlayerError('cannotPlay'));
    };
    document.head.appendChild(script);
  });
  return apiLoading;
}

/**
 * A YouTube video, through YouTube's own embedded player with its controls
 * hidden — the room's control bar drives it, so every viewer's player does
 * only what the room says.
 *
 * A video its owner does not allow on other sites fails with
 * `notEmbeddable`; a removed or private one with `notFound`.
 */
export class YoutubePlayer implements VideoPlayer {
  readonly ready: Promise<void>;
  private player: YtPlayer | null = null;
  private readonly handlers: ((status: PlayerStatus) => void)[] = [];
  private readonly frame: HTMLElement;
  private destroyed = false;

  constructor(host: HTMLElement, videoId: string) {
    this.frame = document.createElement('div');
    this.frame.className = 'h-full w-full';
    host.appendChild(this.frame);

    const emit = (status: PlayerStatus) => this.handlers.forEach((handler) => handler(status));
    this.ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new PlayerError('timeout')), LOAD_TIMEOUT_MS);
      loadYouTubeApi().then((YT) => {
        if (this.destroyed) return;
        this.player = new YT.Player(this.frame, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            controls: 0,
            disablekb: 1,
            fs: 0,
            rel: 0,
            playsinline: 1,
            iv_load_policy: 3,
            modestbranding: 1,
            origin: location.origin,
          },
          events: {
            onReady: () => {
              clearTimeout(timer);
              emit('ready');
              resolve();
            },
            onStateChange: (event: { data: number }) => {
              if (event.data === STATE.PLAYING) emit('playing');
              else if (event.data === STATE.PAUSED) emit('paused');
              else if (event.data === STATE.BUFFERING) emit('buffering');
              else if (event.data === STATE.ENDED) emit('ended');
            },
            onError: (event: { data: number }) => {
              clearTimeout(timer);
              emit('error');
              // 101 / 150: the owner does not allow embedding. 100: removed or private.
              reject(new PlayerError(event.data === 101 || event.data === 150 ? 'notEmbeddable' : event.data === 100 ? 'notFound' : 'cannotPlay'));
            },
          },
        });
      }, (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof PlayerError ? error : new PlayerError('cannotPlay'));
      });
    });
    this.ready.catch(() => undefined);
  }

  /**
   * YouTube gives no error when the browser blocks autoplay — the video just
   * stays where it is. So: ask it to play, and call it blocked if it has not
   * started within a second and a half.
   */
  async play(): Promise<'playing' | 'blocked'> {
    const player = this.player;
    if (!player) return 'blocked';
    player.playVideo();
    for (let waited = 0; waited < 1500; waited += 100) {
      const state = player.getPlayerState();
      if (state === STATE.PLAYING || state === STATE.BUFFERING) return 'playing';
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return 'blocked';
  }

  pause(): void {
    this.player?.pauseVideo();
  }

  seek(seconds: number): void {
    this.player?.seekTo(Math.max(0, seconds), true);
  }

  currentTime(): number {
    return this.player?.getCurrentTime() ?? 0;
  }

  duration(): number {
    return this.player?.getDuration() ?? 0;
  }

  isPlaying(): boolean {
    const state = this.player?.getPlayerState();
    return state === STATE.PLAYING || state === STATE.BUFFERING;
  }

  setMuted(muted: boolean): void {
    if (muted) this.player?.mute();
    else this.player?.unMute();
  }

  onStatus(handler: (status: PlayerStatus) => void): void {
    this.handlers.push(handler);
  }

  destroy(): void {
    this.destroyed = true;
    this.handlers.length = 0;
    this.player?.destroy();
    this.frame.remove();
  }
}
