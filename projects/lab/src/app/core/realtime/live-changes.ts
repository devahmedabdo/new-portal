import { inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { buffer, debounceTime, filter } from 'rxjs';

import { LabArea, LabChange } from './lab-change';
import { SocketService } from './socket.service';

/**
 * Keeps a screen current with what other PCs do: calls `refresh` with the changes
 * gathered when writes in one of `areas` arrive — at most once per `quietMs` of
 * quiet, so twenty results from an analyser are one refresh, not twenty — and
 * after the socket comes back from a gap (`all`).
 *
 * A field initializer (it needs the injection context), placed AFTER whatever
 * `refresh` uses: field initializers run in order.
 *
 *   private readonly live = onLabChanges(['visits', 'results'], () => this.store.revalidate());
 *
 * Use `revalidate()`, not `reload()`, on a list: it refreshes in the background
 * with no loading flicker, keeping the filters and the page.
 */
export function onLabChanges(areas: readonly LabArea[], refresh: (changes: LabChange[]) => void, { quietMs = 800 } = {}): void {
  const wanted = inject(SocketService).changes.pipe(filter((change) => change.area === 'all' || areas.includes(change.area)));
  wanted
    .pipe(
      buffer(wanted.pipe(debounceTime(quietMs))),
      filter((changes) => changes.length > 0),
      takeUntilDestroyed(),
    )
    .subscribe(refresh);
}
