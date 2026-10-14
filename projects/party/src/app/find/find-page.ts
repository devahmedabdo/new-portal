import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { Alert, Badge, Btn, Card, Icon, SaControl } from '@space/ui';
import { map } from 'rxjs';

import { Toaster } from '../core/toaster';
import { BlobHelp } from '../party/blob-help';
import { blobSite } from '../party/blob-url';
import { PartyApi } from '../party/party.api';
import { ExtractResult, FoundVideo } from '../party/party.models';

/**
 * "This page has the video I want — what is its address?"
 *
 * The server reads the page (it cannot run it) and lists the videos it names:
 * the page's own players, its link-preview tags, its structured data, an
 * embedded YouTube player, links and scripts. From here a video goes into the
 * room the person came from (`?room=`), or into a new room.
 *
 * What it cannot find, it cannot find honestly: a player built only in the
 * browser, a stream behind DRM or a login. The screen says so rather than
 * pretending.
 */
@Component({
  selector: 'app-find-page',
  templateUrl: './find-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, RouterLink, Alert, Badge, Btn, Card, Icon, SaControl, BlobHelp],
})
export class FindPage {
  private readonly api = inject(PartyApi);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toaster = inject(Toaster);

  /** The room this person came from — a video found here goes straight back into it. */
  protected readonly room = toSignal(this.route.queryParamMap.pipe(map((params) => params.get('room'))), {
    initialValue: this.route.snapshot.queryParamMap.get('room'),
  });

  protected pageUrl = '';
  protected readonly searching = signal(false);
  protected readonly result = signal<ExtractResult | null>(null);
  protected readonly error = signal<string | null>(null);
  /** Set when a `blob:` address was pasted: the site it came from ('' when it names none). */
  protected readonly blobSite = signal<string | null>(null);

  protected find(): void {
    const url = this.pageUrl.trim();
    if (!url || this.searching()) return;
    this.error.set(null);
    // A blob: address is not a page and not a video anyone else can open — see blob-url.ts.
    this.blobSite.set(blobSite(url));
    if (this.blobSite() !== null) {
      this.result.set(null);
      return;
    }
    this.searching.set(true);
    this.api.extract(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`).subscribe({
      next: (result) => {
        this.searching.set(false);
        this.result.set(result);
      },
      error: (error: unknown) => {
        this.searching.set(false);
        this.result.set(null);
        this.error.set(error instanceof ApiError ? error.message : null);
      },
    });
  }

  protected use(video: FoundVideo): void {
    const room = this.room();
    if (room) void this.router.navigate(['/room', room], { queryParams: { load: video.url } });
    else void this.router.navigate(['/'], { queryParams: { video: video.url } });
  }

  protected async copy(video: FoundVideo): Promise<void> {
    try {
      await navigator.clipboard.writeText(video.url);
      this.toaster.success('party.find.copied');
    } catch {
      this.toaster.warning('party.room.copyFailed');
    }
  }

  protected thumbnail(video: FoundVideo): string | null {
    if (video.poster) return video.poster;
    return video.kind === 'youtube' && video.youtubeId ? `https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg` : null;
  }
}
