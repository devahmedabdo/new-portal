import { Signal, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CacheService } from '@space/core-http';
import { AppLang, LocalizedText, localize } from '@space/core-translate';
import { catchError, of } from 'rxjs';

import { ObjectId } from '../../../core/models/erp.models';

/** A `/lookup` row — the label already localized by the server from `x-lang`. */
export interface LookupRow {
  _id: ObjectId;
  label: string;
}

/**
 * The production lines' names, read through the cache the line picker uses.
 *
 * Both "output by line" charts are drawn from rows that carry `productionLineId`
 * and no name — the aggregation groups by id — so the name is a lookup away.
 * It is read up front rather than borrowed from the picker: the picker fetches
 * only when it is opened, so a chart that waited for it printed `#fbf13e` under
 * its column until somebody happened to open the filter.
 *
 * Call it from a field initializer; it needs an injection context.
 */
export function productionLineNames(): Signal<LookupRow[]> {
  const rows = signal<LookupRow[]>([]);
  inject(CacheService)
    .get_data<LookupRow[]>({ name: 'production-lines' })
    .pipe(
      catchError(() => of([] as LookupRow[])),
      takeUntilDestroyed(),
    )
    .subscribe((result) => rows.set(result ?? []));
  return rows.asReadonly();
}

/**
 * A line's name for a chart category or a table cell.
 *
 * Falls back to a short id rather than a blank while the names load, or for a
 * line the lookup no longer lists: an unnamed column must still be told apart
 * from its neighbours.
 */
export function lineName(
  rows: readonly LookupRow[],
  id: ObjectId | 'unassigned',
  unassigned: string,
): string {
  if (id === 'unassigned') return unassigned;
  const match = rows.find((row) => String(row._id) === String(id));
  return match?.label ?? `#${String(id).slice(-6)}`;
}

/**
 * A chart category as text.
 *
 * The overview's `wasteByType` names each type as the stored `{ ar, en }`, not
 * a string, and `<app-chart>` stringifies whatever it is handed — which is how
 * every bar came to be labelled `[object Object]`.
 */
export function categoryText(value: string | LocalizedText, lang: AppLang): string {
  return typeof value === 'string' ? value : localize(value, lang) || '';
}
