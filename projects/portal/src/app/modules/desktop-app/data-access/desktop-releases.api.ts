import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';

/**
 * `/desktop-releases` (admin `apps/admin/src/modules/desktop-releases`, its
 * FRONTEND.md) — the laboratory's desktop app as published for download, and
 * telling every customer about it. The types mirror the server's word for
 * word: a renamed field reads `undefined` forever and draws an empty card.
 */

/** `broken`: a manifest is there but the server cannot read it (`problem` says why). */
export type ReleaseState = 'none' | 'broken' | 'published';

export interface PublishedRelease {
  product: 'space-lab-desktop';
  version: string;
  publishedAt: string;
  /** The release key that signed it (`server/update-keys.js`). */
  kid: string;
  file: string;
  size: number;
  sha256: string;
  notes: { ar: string; en: string };
  /** The signature file is there — the server does not check it; every installed app does. */
  signed: boolean;
  /** The installer is there, at the signed size. */
  installerFound: boolean;
  downloadUrl: string;
}

export interface ReleaseNotice {
  _id: string;
  version: string;
  sentAt: string;
  sentBy: string | null;
  customers: number;
  users: number;
  again: boolean;
}

export interface DesktopReleasesOverview {
  state: ReleaseState;
  problem?: string;
  release: PublishedRelease | null;
  /** Who a notice would reach now: laboratory customers working online, and their active users. */
  audience: { customers: number; users: number };
  /** The last 20 sent, newest first. */
  notices: ReleaseNotice[];
}

export interface NoticeSent {
  version: string;
  customers: number;
  users: number;
  sentAt: string;
}

@Injectable({ providedIn: 'root' })
export class DesktopReleasesApi {
  private readonly api = inject(ApiService);

  overview(): Observable<DesktopReleasesOverview> {
    return this.api.get<DesktopReleasesOverview>('desktop-releases');
  }

  /** A notification for every active user of every laboratory customer working online. `again` for a version already announced. */
  notify(version: string, again: boolean): Observable<NoticeSent> {
    return this.api.post<NoticeSent>('desktop-releases/notify', { version, again });
  }
}
