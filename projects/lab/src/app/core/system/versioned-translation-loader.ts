import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Translation, TranslocoLoader } from '@jsverse/transloco';
import { Observable, from, switchMap } from 'rxjs';

import { BuildVersionService } from './build-version.service';

/** The address of a language's translations: under this build's version when the page has one. */
export function translationUrl(lang: string, version: string | null): string {
  return `/i18n/${lang}.json${version ? `?v=${encodeURIComponent(version)}` : ''}`;
}

/**
 * The translations, asked for under this build's version — `/i18n/ar.json?v=1.1.2`
 * — on a laboratory's own server, whose screens carry `space-lab-version.json`.
 *
 * `ar.json` keeps its name from one build to the next, and a laboratory's own
 * server used to hand it out as unchanging for a year: a PC whose server was
 * updated kept the old file, and every key added since showed as its raw name
 * (`lis.thisPc.tabs.updates`). The servers now ask the browser to check again
 * (desktop/src/shared/static-cache.js), but a copy kept under the old rule is
 * never checked — a new address is what reaches it. In the cloud the page has
 * no version, and the address is the plain one.
 */
@Injectable({ providedIn: 'root' })
export class VersionedTranslationLoader implements TranslocoLoader {
  private readonly http = inject(HttpClient);
  private readonly versions = inject(BuildVersionService);

  getTranslation(lang: string): Observable<Translation> {
    return from(this.versions.ready()).pipe(switchMap(() => this.http.get<Translation>(translationUrl(lang, this.versions.page()))));
  }
}
