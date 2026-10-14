import { Injectable, inject, signal } from '@angular/core';
import { ViewportService } from '@space/core-bootstrap';
import { StorageService } from '@space/core-storage';

import { CONVOYS_NAV } from './sidebar.config';

const PIN_KEY = 'convoys.sidebar.pinned';

/**
 * Rail state. There is nothing to resolve — no permissions, no roles — so the
 * navigation is the constant; this only owns whether the rail is expanded.
 *
 * It starts collapsed on a phone whatever was stored, because the expanded
 * rail is a full-screen drawer there and opening the app into one would hide
 * the screen the user actually asked for.
 */
@Injectable({ providedIn: 'root' })
export class SidebarService {
  private readonly viewport = inject(ViewportService);
  private readonly storage = inject(StorageService);

  readonly sections = CONVOYS_NAV;

  readonly pinned = signal<boolean>(
    this.storage.get<boolean>(PIN_KEY, false) === true && !this.viewport.isMobile(),
  );

  pin(pinned: boolean): void {
    this.storage.set(PIN_KEY, pinned);
    this.pinned.set(pinned);
  }

  toggle(): void {
    this.pin(!this.pinned());
  }
}
