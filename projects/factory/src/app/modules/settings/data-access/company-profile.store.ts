import { Injectable, inject, signal } from '@angular/core';
import { Observable, from, of, shareReplay, switchMap, tap } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { CompanyProfileApi } from './company.api';
import { CompanyProfile } from './company.models';

/**
 * The factory's identity, held once for the whole app.
 *
 * ## Why this is a store and not just an API call
 *
 * It is read on **every print**, and it changes about once a year. Fetching it
 * per job would be a round trip for an answer that has not moved.
 *
 * The logo cannot be an `<img src>` pointing at the endpoint: that endpoint is
 * authenticated and serves an attachment, so the bytes have to be fetched and
 * turned into an object URL. Doing that per print would leak a URL per job.
 *
 * And **`PrintService.printComponent` builds with the ROOT injector**, so a
 * print document can only reach services provided at the root. `providedIn:
 * 'root'` here is not a preference; it is what lets the letterhead see this at
 * all.
 *
 * ## The print job is synchronous, so `ensureLoaded()` must be honest
 *
 * `printComponent` renders, ticks, and calls `window.print()` on the **next
 * animation frame**. Whatever is not painted by then is not on the paper. So
 * this store resolves only when the letterhead is genuinely ready to paint —
 * which took two fixes, both of which produced the same intermittent symptom of
 * a logo that printed on some jobs and not others.
 */
@Injectable({ providedIn: 'root' })
export class CompanyProfileStore {
  private readonly api = inject(CompanyProfileApi);

  /** The profile, once loaded. `null` until then. */
  readonly profile = signal<CompanyProfile | null>(null);

  /** An object URL for the logo bytes, or `null` when there is no logo. */
  readonly logoUrl = signal<string | null>(null);

  /**
   * Whether a completed load is being held — profile **and** decoded logo.
   *
   * The early-return used to key on `profile()`, and that was the first of the
   * two bugs: `profile.set()` happens in the first `tap`, *before* the logo is
   * fetched. A second caller arriving during that window saw a truthy profile
   * and got an immediate answer with `logoUrl()` still null — so whichever
   * print happened to be second came out without a letterhead. Two prints in
   * quick succession is not an unusual thing to do.
   */
  private ready = false;

  /** The in-flight (or completed) load, so concurrent callers share one. */
  private inFlight: Observable<CompanyProfile> | null = null;

  /**
   * Loads the profile and its logo once, and replays the result afterwards.
   *
   * A failure resolves to whatever is already held rather than throwing: a
   * missing letterhead must never stop somebody printing an invoice they need.
   * The document renders with the fields it has, which on a fresh installation
   * is none of them.
   */
  ensureLoaded(): Observable<CompanyProfile | null> {
    if (this.ready) return of(this.profile());
    if (this.inFlight) return this.inFlight;

    this.inFlight = this.api.current().pipe(
      tap((profile) => this.profile.set(profile)),
      switchMap((profile) =>
        profile.logo?.fileKey
          ? this.api.downloadLogo().pipe(
              // `switchMap`, not `tap`: holding the object URL is not enough —
              // the bytes have to be DECODED before the chain completes. See
              // `holdLogo`.
              switchMap((res) => from(this.holdLogo(res.body))),
              map(() => profile),
              // A logo that will not load is a letterhead without a picture,
              // not a print that fails.
              catchError(() => of(profile)),
            )
          : of(profile),
      ),
      tap(() => (this.ready = true)),
      shareReplay({ bufferSize: 1, refCount: false }),
    );

    return this.inFlight.pipe(catchError(() => of(this.profile())));
  }

  /**
   * Drops what is held so the next read re-fetches.
   *
   * Called by the settings screen after a save — otherwise the letterhead would
   * go on printing the old name until the tab was reloaded, which is exactly
   * the kind of staleness nobody connects to the edit they just made.
   */
  invalidate(): void {
    this.ready = false;
    this.inFlight = null;
    this.profile.set(null);
    void this.holdLogo(null);
  }

  /**
   * Swaps the object URL **and waits for the browser to decode the image**.
   *
   * ## The decode is the whole point of this method
   *
   * This was the second bug, and the one that made the symptom intermittent.
   * An `<img>` given a fresh `src` is not painted synchronously: the browser
   * fetches (yes, even from a `blob:` URL) and decodes asynchronously, and
   * `window.print()` snapshots what is laid out *now*. `printComponent` opens
   * the dialog one animation frame after mounting the document — nowhere near
   * enough for a first decode — so the logo made it onto the paper only when
   * the browser happened to have that bitmap cached from an earlier render.
   * Hence "sometimes".
   *
   * Decoding here, before `ensureLoaded()` completes, puts the bitmap in the
   * browser's cache. The `<img>` the letterhead then creates for the same URL
   * paints in the frame it is mounted in.
   *
   * A decode failure is swallowed: a corrupt logo is a letterhead without a
   * picture, never a print that does not happen.
   */
  private async holdLogo(blob: Blob | null): Promise<void> {
    const previous = this.logoUrl();
    if (previous) URL.revokeObjectURL(previous);

    if (!blob) {
      this.logoUrl.set(null);
      return;
    }

    const url = URL.createObjectURL(blob);
    this.logoUrl.set(url);

    try {
      const image = new Image();
      image.src = url;
      await image.decode();
    } catch {
      // Keep the URL: a browser that cannot pre-decode may still paint it.
    }
  }
}
