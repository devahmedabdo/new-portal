import { ParamMap, Params } from '@angular/router';

import { FilterRange, ListQuery } from '@space-core-http';
import { FilterControlValue, FilterSegment } from './filter-control';

/**
 * Pure filter ⇆ query / URL plumbing — no Angular, no store. The data-table
 * store composes these so all filter logic (segment routing, draft staging,
 * URL round-trip) lives with the filter capability, not in the store.
 *
 * The five backend segments (see `FilterSegment` / `HasFilter.php`) map to five
 * query slices and five URL key prefixes. A new UI control never touches this:
 * it just declares its `segment`.
 */

/** Query slices that hold filter values, keyed by segment. */
export type FilterSliceKey = 'columns' | 'fetch' | 'scope' | 'ranges' | 'timeRanges';

/** The draft mirror of the query's filter slices (manual-mode staging). */
export type FilterDraft = Pick<ListQuery, FilterSliceKey>;

/** A field's `segment` → the query slice it writes to (mirrors `HasFilter.php`). */
export const SEGMENT_KEY: Record<FilterSegment, FilterSliceKey> = {
  column: 'columns',
  fetch: 'fetch',
  scope: 'scope',
  'range-date': 'ranges',
  'range-time': 'timeRanges',
};

/** Each segment's dot-terminated URL key prefix. Unambiguous: 'f.' only matches
 *  `f.<col>` (next char is a dot), never 'ff.'/'frd.'/… — so order doesn't matter. */
const SEGMENT_PREFIX: Record<FilterSegment, string> = {
  column: 'f.',
  fetch: 'ff.',
  scope: 'fs.',
  'range-date': 'frd.',
  'range-time': 'frt.',
};

const FILTER_SEGMENTS = Object.keys(SEGMENT_PREFIX) as FilterSegment[];

/** The distinct query slice keys that hold filters (the single source of truth). */
export const FILTER_SLICE_KEYS = [...new Set(Object.values(SEGMENT_KEY))] as FilterSliceKey[];

/** Spread to clear every filter slice at once (reset). */
export const EMPTY_FILTERS: FilterDraft = Object.fromEntries(
  FILTER_SLICE_KEYS.map((key) => [key, undefined]),
) as FilterDraft;

/** The filter slices of a query (the draft baseline on open / URL restore). */
export function pickFilters(query: ListQuery): FilterDraft {
  const draft: Record<string, unknown> = {};
  for (const key of FILTER_SLICE_KEYS) draft[key] = query[key];
  return draft as FilterDraft;
}

/** True when the query carries any applied filter (any segment). */
export function hasAnyFilter(query: ListQuery): boolean {
  return FILTER_SLICE_KEYS.some((key) => query[key] !== undefined);
}

/** Set (or delete, when `value` is undefined) one column inside one draft slice. */
export function patchSlice(
  draft: FilterDraft,
  segment: FilterSegment,
  column: string,
  value: FilterControlValue | null | undefined,
): FilterDraft {
  const key = SEGMENT_KEY[segment];
  const slice = { ...((draft[key] as Record<string, unknown>) ?? {}) };
  if (value == null) delete slice[column];
  else slice[column] = value;
  return { ...draft, [key]: Object.keys(slice).length ? slice : undefined } as FilterDraft;
}

/** Empty filter value: unset scalar/list, a false scope toggle, or a blank range. */
export function isEmptyFilter(value: FilterControlValue | null): boolean {
  if (value === null || value === undefined || value === '' || value === false) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') {
    const range = value as FilterRange;
    return !range.from && !range.to;
  }
  return false;
}

// ----- URL round-trip --------------------------------------------------------

/** Decode every filter segment from the URL params into query slices. */
export function readFilterParams(params: ParamMap): FilterDraft {
  const slices: Record<string, Record<string, unknown>> = {};
  for (const key of params.keys) {
    const match = matchFilterParam(key);
    const raw = match && params.get(key);
    if (!match || !raw) continue;
    const value = decodeFilterParam(match.segment, raw);
    if (value == null) continue;
    (slices[SEGMENT_KEY[match.segment]] ??= {})[match.column] = value;
  }
  return slices as FilterDraft;
}

/** The filter param keys currently in the URL — cleared before writing fresh ones. */
export function staleFilterKeys(keys: readonly string[]): string[] {
  return keys.filter((key) => matchFilterParam(key) !== null);
}

/** Encode a query's filter slices into prefixed `{ key: value }` URL params. */
export function writeFilterParams(query: ListQuery): Params {
  const params: Params = {};
  for (const segment of FILTER_SEGMENTS) {
    const slice = query[SEGMENT_KEY[segment]] as Record<string, unknown> | undefined;
    for (const [column, value] of Object.entries(slice ?? {})) {
      const encoded = encodeFilterParam(segment, value);
      if (encoded != null) params[SEGMENT_PREFIX[segment] + column] = encoded;
    }
  }
  return params;
}

/** Which segment + column a query-param key encodes, or null if not a filter key. */
function matchFilterParam(key: string): { segment: FilterSegment; column: string } | null {
  for (const segment of FILTER_SEGMENTS) {
    const prefix = SEGMENT_PREFIX[segment];
    if (key.startsWith(prefix)) return { segment, column: key.slice(prefix.length) };
  }
  return null;
}

/** Serialize one filter value for the URL, or null to omit it. */
function encodeFilterParam(segment: FilterSegment, value: unknown): string | null {
  if (segment === 'range-date' || segment === 'range-time') {
    const range = value as FilterRange;
    return range?.from && range?.to ? `${range.from}~${range.to}` : null;
  }
  if (segment === 'scope') return value ? '1' : null;
  if (value == null) return null;
  if (Array.isArray(value)) return value.length ? value.join(',') : null;
  if (typeof value === 'object') return null; // nested child filters aren't URL-synced
  return String(value);
}

/** Parse one URL value back into a filter value, or null to skip it. */
function decodeFilterParam(segment: FilterSegment, raw: string): FilterControlValue | null {
  if (segment === 'range-date' || segment === 'range-time') {
    const [from, to] = raw.split('~');
    return from && to ? { from, to } : null;
  }
  if (segment === 'scope') return raw === '1' ? true : null;
  return raw; // column / fetch: keep the CSV string; controls coerce it
}
