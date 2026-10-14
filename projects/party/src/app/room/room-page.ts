import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn, Card, Icon, Loading, SaControl } from '@space/ui';
import { distinctUntilChanged, filter, map } from 'rxjs';

import { Identity } from '../core/identity';
import { Toaster } from '../core/toaster';
import { ActivityEntry, RoomSession } from '../party/room-session';
import { BlobHelp } from '../party/blob-help';
import { blobSite } from '../party/blob-url';
import { formatTime } from '../party/sync';

/**
 * One room: the video everyone watches, its controls, the code to invite
 * others with, who is here and what they did.
 *
 * Everything that moves goes through `RoomSession`: this page draws it and
 * forwards clicks. The code comes from the URL — read as a stream, since the
 * router reuses this page when the code in the URL changes — so a link to the
 * room is the invitation itself. A person with no name yet is asked for one
 * first: it is what everyone else sees.
 */
@Component({
  selector: 'app-room-page',
  templateUrl: './room-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, RouterLink, Alert, Btn, Card, Icon, Loading, SaControl, BlobHelp],
  providers: [RoomSession],
})
export class RoomPage {
  protected readonly session = inject(RoomSession);
  protected readonly identity = inject(Identity);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toaster = inject(Toaster);

  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly playerHost = viewChild<ElementRef<HTMLElement>>('playerHost');

  protected readonly code = signal<string | null>(null);
  protected nameDraft = '';
  protected videoUrl = '';
  protected readonly loadingVideo = signal(false);
  protected readonly loadError = signal<string | null>(null);
  /** Set when a `blob:` address was pasted: the site it came from ('' when it names none). */
  protected readonly blobSite = signal<string | null>(null);

  /** While the seek bar is being dragged it shows the drag, not the playing video. */
  protected readonly scrubbing = signal<number | null>(null);
  protected readonly shownTime = computed(() => this.scrubbing() ?? this.session.time());
  protected readonly progress = computed(() => {
    const duration = this.session.duration();
    return duration ? Math.min(100, (this.shownTime() * 100) / duration) : 0;
  });
  protected readonly needsName = computed(() => !this.identity.name());
  protected readonly inviteLink = computed(() => (this.code() ? `${location.origin}/room/${this.code()}` : ''));

  protected readonly formatTime = formatTime;

  constructor() {
    this.route.paramMap
      .pipe(
        map((params) => (params.get('code') ?? '').toUpperCase()),
        filter(Boolean),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe((code) => this.code.set(code));

    // Join once there is a code AND a name to join with.
    effect(() => {
      const code = this.code();
      if (code && !this.needsName() && this.session.status() === 'idle') void this.joinAndLoad(code);
    });

    // The player's box exists only once the room has rendered; hand it over when it does.
    effect(() => {
      const host = this.playerHost()?.nativeElement;
      if (host && this.session.status() === 'joined') void this.session.attach(host);
    });
  }

  protected saveName(): void {
    if (this.nameDraft.trim()) this.identity.setName(this.nameDraft);
  }

  /** Join, then — arrived from "Find a video" with `?load=` — load that video for the room. */
  private async joinAndLoad(code: string): Promise<void> {
    await this.session.join(code);
    const pending = this.route.snapshot.queryParamMap.get('load');
    if (pending && this.session.status() === 'joined') {
      void this.router.navigate([], { relativeTo: this.route, queryParams: { load: null }, queryParamsHandling: 'merge', replaceUrl: true });
      this.videoUrl = pending;
      await this.loadVideo();
    }
  }

  protected async loadVideo(): Promise<void> {
    const url = this.videoUrl.trim();
    this.loadError.set(null);
    // A blob: address lives only in the tab that made it — say how to find the real one, send nothing.
    this.blobSite.set(blobSite(url));
    if (!url || this.loadingVideo() || this.blobSite() !== null) return;
    this.loadingVideo.set(true);
    const error = await this.session.load(url);
    this.loadingVideo.set(false);
    if (error) this.loadError.set(`party.errors.${error}`);
    else this.videoUrl = '';
  }

  protected scrub(event: Event): void {
    this.scrubbing.set(Number((event.target as HTMLInputElement).value));
  }

  protected commitScrub(event: Event): void {
    const position = Number((event.target as HTMLInputElement).value);
    this.scrubbing.set(null);
    void this.session.seek(position);
  }

  /** Ten seconds back or forward — the steps people take when someone missed a line. */
  protected skip(seconds: number): void {
    const duration = this.session.duration() || Infinity;
    void this.session.seek(Math.min(duration, Math.max(0, this.session.time() + seconds)));
  }

  protected toggleFullscreen(): void {
    const stage = this.stage()?.nativeElement;
    if (!stage) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stage.requestFullscreen?.();
  }

  protected async copy(text: string, messageKey: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.toaster.success(messageKey);
    } catch {
      this.toaster.warning('party.room.copyFailed');
    }
  }

  /** The phone's own share sheet where there is one; a copied link everywhere else. */
  protected async share(): Promise<void> {
    const link = this.inviteLink();
    const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> };
    if (nav.share) {
      try {
        await nav.share({ title: document.title, url: link });
        return;
      } catch {
        // Dismissed, or not allowed here: fall back to copying.
      }
    }
    await this.copy(link, 'party.room.linkCopied');
  }

  protected activityKey(entry: ActivityEntry): string {
    return `party.activity.${entry.kind}`;
  }

  protected initials(name: string): string {
    return name.trim().slice(0, 1).toUpperCase() || '?';
  }
}
