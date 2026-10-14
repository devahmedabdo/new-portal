import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { errorInterceptor } from './core/http/error.interceptor';
import { langInterceptor } from './core/http/lang.interceptor';
import { Identity } from './core/identity';
import { Shell } from './core/layout/shell';
import { FindPage } from './find/find-page';
import { HomePage } from './home/home-page';
import { PartySocket } from './party/party-socket';
import { Ack, RoomView } from './party/party.models';
import { PLAYER_FACTORY } from './party/players/player-factory';
import { VideoPlayer } from './party/players/video-player';
import { RoomPage } from './room/room-page';

/**
 * Every screen renders, in the states a person actually meets — and each case
 * checks the BRANCH it meant to reach (keys come back as-is from the echo
 * loader), so a test cannot pass by rendering the wrong half of an `@if`.
 * A broken template is caught only by rendering it.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ROOM: RoomView = {
  code: 'AB3K9Q',
  name: 'Friday film',
  hostName: 'Sara',
  video: null,
  playback: { playing: false, position: 0, updatedAt: new Date().toISOString() },
  position: 0,
  serverTime: new Date().toISOString(),
  createdAt: new Date().toISOString(),
};

class FakeSocket {
  readonly connected = signal(true);
  readonly sent: { event: string; payload: any }[] = [];
  answers: Record<string, (payload: any) => Ack<any>> = {
    'time:sync': () => ({ ok: true, serverTime: Date.now() }),
    'room:join': () => ({ ok: true, room: ROOM, members: [{ memberId: 'me', name: 'Ahmed' }, { memberId: 'sara', name: 'Sara' }] }),
  };
  on() {
    return () => undefined;
  }
  onReconnect() {
    return () => undefined;
  }
  async request(event: string, payload: any = {}) {
    this.sent.push({ event, payload });
    return this.answers[event]?.(payload) ?? { ok: true };
  }
}

const fakePlayer = (): VideoPlayer => ({
  ready: Promise.resolve(),
  play: async () => 'playing',
  pause: () => undefined,
  seek: () => undefined,
  currentTime: () => 0,
  duration: () => 0,
  isPlaying: () => false,
  setMuted: () => undefined,
  onStatus: () => undefined,
  destroy: () => undefined,
});

function configure(name = 'Ahmed') {
  const socket = new FakeSocket();
  const identity = { name: signal(name), memberId: 'me', setName: (value: string) => identity.name.set(value.trim()) };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(withInterceptors([langInterceptor, errorInterceptor])),
      provideHttpClientTesting(),
      provideRouter([
        {
          path: '',
          component: Shell,
          children: [
            { path: '', component: HomePage },
            { path: 'room/:code', component: RoomPage },
            { path: 'find', component: FindPage },
          ],
        },
      ]),
      { provide: PartySocket, useValue: socket },
      { provide: Identity, useValue: identity },
      { provide: PLAYER_FACTORY, useValue: fakePlayer },
    ] as never[],
  });
  return { socket, identity };
}

async function open(url: string, name?: string) {
  const { socket, identity } = configure(name);
  const harness = await RouterTestingHarness.create(url);
  await harness.fixture.whenStable();
  harness.detectChanges();
  const host = harness.fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await harness.fixture.whenStable();
    harness.detectChanges();
  };
  return { harness, host, socket, identity, settle, http: TestBed.inject(HttpTestingController), router: TestBed.inject(Router) };
}

const click = (host: HTMLElement, selector: string) =>
  (host.querySelector(`${selector} button`) ?? host.querySelector<HTMLElement>(selector))!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

describe('the shell', () => {
  it('draws the title and the way to find a video', async () => {
    const { host } = await open('/');
    expect(host.querySelector('[data-shell-home]')?.textContent).toContain('app.title');
    expect(host.querySelector('[data-shell-find]')).not.toBeNull();
    expect(host.querySelector('[data-app-menu]')).not.toBeNull();
  });
});

describe('the home screen', () => {
  it('offers both doors: open a room, join one', async () => {
    const { host } = await open('/');
    expect(host.querySelector('[data-home-create]')).not.toBeNull();
    expect(host.querySelector('[data-home-join]')).not.toBeNull();
    expect(host.querySelector('[data-home-find]')).not.toBeNull();
  });

  it('asks for a name before opening a room', async () => {
    const { host, http, settle } = await open('/', '');
    click(host, '[data-home-create-btn]');
    await settle();
    expect(host.querySelector('[data-home-name]')?.textContent).toContain('party.home.nameRequired');
    http.expectNone((req) => req.url.endsWith('/rooms'));
  });

  it('opens a room and goes into it', async () => {
    const { host, http, router, settle } = await open('/');
    click(host, '[data-home-create-btn]');
    const request = http.expectOne((req) => req.url.endsWith('/rooms'));
    expect(request.request.body).toEqual({ hostName: 'Ahmed' });
    request.flush(ROOM);
    await settle();
    expect(router.url).toBe('/room/AB3K9Q');
  });

  it('turns away a code that cannot be one, and goes into a room with one that can', async () => {
    const { host, router, harness, settle } = await open('/');
    const page = harness.fixture.debugElement.query((el) => el.componentInstance instanceof HomePage).componentInstance as any;
    page.code = 'AB3';
    click(host, '[data-home-join-btn]');
    await settle();
    expect(host.querySelector('[data-home-code]')?.textContent).toContain('party.home.codeInvalid');
    page.code = 'ab3 k9q';
    click(host, '[data-home-join-btn]');
    await settle();
    expect(router.url).toBe('/room/AB3K9Q');
  });

  it('says which video a room opened from "Find" will start with', async () => {
    const { host } = await open('/?video=https%3A%2F%2Fcdn.example.com%2Fa.mp4');
    expect(host.querySelector('[data-home-pending-video]')?.textContent).toContain('https://cdn.example.com/a.mp4');
  });
});

describe('the room', () => {
  it('asks a newcomer through an invitation link for a name first', async () => {
    const { host, socket } = await open('/room/AB3K9Q', '');
    expect(host.querySelector('[data-room-name-prompt]')).not.toBeNull();
    expect(socket.sent).toHaveLength(0);
  });

  it('joins and draws the stage, the code, who is here and the controls', async () => {
    const { host, socket, settle } = await open('/room/AB3K9Q');
    await vi.waitFor(async () => {
      await settle();
      expect(host.querySelector('[data-room-stage]')).not.toBeNull();
    });
    expect(socket.sent.find((message) => message.event === 'room:join')?.payload).toEqual({ code: 'AB3K9Q', name: 'Ahmed', memberId: 'me' });
    expect(host.querySelector('[data-room-code]')?.textContent).toContain('AB3K9Q');
    expect(host.querySelectorAll('[data-room-member]')).toHaveLength(2);
    expect(host.querySelector('[data-room-empty]')?.textContent).toContain('party.room.noVideo');
    expect(host.querySelector('[data-room-controls] [data-room-toggle]')).not.toBeNull();
    expect(host.querySelector('[data-room-find] ')?.getAttribute('href')).toBe('/find?room=AB3K9Q');
  });

  it('says so when no room has the code', async () => {
    const { host, settle } = await openRefused();
    await vi.waitFor(async () => {
      await settle();
      expect(host.querySelector('[data-room-not-found]')).not.toBeNull();
    });
  });

  it('explains a blob: link instead of sending it — it only exists in the tab that made it', async () => {
    const { host, socket, settle, harness } = await open('/room/AB3K9Q');
    await vi.waitFor(async () => {
      await settle();
      expect(host.querySelector('[data-room-load]')).not.toBeNull();
    });
    const page = harness.fixture.debugElement.query((el) => el.componentInstance instanceof RoomPage).componentInstance as any;
    page.videoUrl = 'blob:https://vipserver.liiivideo.com/1a492135-8956-4a7b-b06e-895f5df0587a';
    await page.loadVideo();
    await settle();
    expect(host.querySelector('[data-blob-help]')).not.toBeNull();
    expect(socket.sent.some((message) => message.event === 'player:load')).toBe(false);
  });

  it('shows why a link could not be played for everyone', async () => {
    const { host, socket, settle, harness } = await open('/room/AB3K9Q');
    await vi.waitFor(async () => {
      await settle();
      expect(host.querySelector('[data-room-load]')).not.toBeNull();
    });
    socket.answers['player:load'] = () => ({ ok: false, error: 'unsupportedVideo' });
    const page = harness.fixture.debugElement.query((el) => el.componentInstance instanceof RoomPage).componentInstance as any;
    page.videoUrl = 'not a link';
    await page.loadVideo();
    await settle();
    expect(host.querySelector('[data-room-video-url]')?.textContent).toContain('party.errors.unsupportedVideo');
  });
});

async function openRefused() {
  const { socket } = configure();
  socket.answers['room:join'] = () => ({ ok: false, error: 'roomNotFound' });
  const harness = await RouterTestingHarness.create('/room/ZZZZZZ');
  const host = harness.fixture.nativeElement as HTMLElement;
  return {
    host,
    settle: async () => {
      await harness.fixture.whenStable();
      harness.detectChanges();
    },
  };
}

describe('finding a video in a page', () => {
  it('lists what the page names, each ready to play in the room it came from', async () => {
    const { host, http, harness, router, settle } = await open('/find?room=AB3K9Q');
    expect(host.querySelector('[data-find-room]')?.textContent).toContain('AB3K9Q');
    const page = harness.fixture.debugElement.query((el) => el.componentInstance instanceof FindPage).componentInstance as any;
    page.pageUrl = 'films.example.com/watch/42';
    click(host, '[data-find-btn]');
    const request = http.expectOne((req) => req.url.endsWith('/extract'));
    // A bare address is taken as https.
    expect(request.request.body).toEqual({ url: 'https://films.example.com/watch/42' });
    request.flush({
      pageUrl: 'https://films.example.com/watch/42',
      title: 'Film 42',
      videos: [
        { url: 'https://cdn.example.com/42.mp4', kind: 'file', foundIn: 'video' },
        { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', kind: 'youtube', youtubeId: 'dQw4w9WgXcQ', foundIn: 'embed' },
      ],
    });
    await settle();
    const cards = host.querySelectorAll('[data-find-video]');
    expect(cards).toHaveLength(2);
    expect(cards[1].querySelector('img')?.getAttribute('src')).toContain('dQw4w9WgXcQ');
    click(cards[0] as HTMLElement, '[data-find-use]');
    await settle();
    expect(decodeURIComponent(router.url)).toBe('/room/AB3K9Q?load=https://cdn.example.com/42.mp4');
  });

  it('explains a blob: link instead of asking the server to read it', async () => {
    const { host, http, harness, settle } = await open('/find');
    const page = harness.fixture.debugElement.query((el) => el.componentInstance instanceof FindPage).componentInstance as any;
    page.pageUrl = 'blob:https://vipserver.liiivideo.com/1a492135-8956-4a7b-b06e-895f5df0587a';
    click(host, '[data-find-btn]');
    await settle();
    expect(host.querySelector('[data-blob-help]')).not.toBeNull();
    http.expectNone((req) => req.url.endsWith('/extract'));
  });

  it('says plainly when a page names no video', async () => {
    const { host, http, harness, settle } = await open('/find');
    const page = harness.fixture.debugElement.query((el) => el.componentInstance instanceof FindPage).componentInstance as any;
    page.pageUrl = 'https://example.com';
    click(host, '[data-find-btn]');
    http.expectOne((req) => req.url.endsWith('/extract')).flush({ pageUrl: 'https://example.com/', title: null, videos: [] });
    await settle();
    expect(host.querySelector('[data-find-none]')).not.toBeNull();
  });

  it('shows the server’s reason when it would not read the page', async () => {
    const { host, http, harness, settle } = await open('/find');
    const page = harness.fixture.debugElement.query((el) => el.componentInstance instanceof FindPage).componentInstance as any;
    page.pageUrl = 'http://127.0.0.1/';
    click(host, '[data-find-btn]');
    http
      .expectOne((req) => req.url.endsWith('/extract'))
      .flush({ success: false, message: 'Only a public http or https address can be read.' }, { status: 400, statusText: 'Bad Request' });
    await settle();
    expect(host.querySelector('[data-find-error]')?.textContent).toContain('Only a public http or https address');
  });
});
