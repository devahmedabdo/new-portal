/**
 * Runs a `provideDataTable` query against rows held in memory.
 *
 * The shared list machinery is written for a paginating backend: it hands the
 * page a `ListQuery` and expects `Observable<Paginated<T>>` back. Nothing in it
 * assumes an HTTP client, so an offline app can satisfy the same contract by
 * filtering, sorting and slicing its own array — which is what this does. Every
 * capability the toolbar offers (search, column filters, date ranges, sorting,
 * paging) therefore works on the convoys screens unchanged.
 *
 * The observable is derived from the collection's `changes$`, so it keeps
 * emitting: saving a visit in a modal re-runs the query and the table behind it
 * repaints without a reload call.
 */
import { ListQuery, Paginated } from '@space/core-http';
import { Observable, map } from 'rxjs';

export interface LocalListOptions<T> {
  /** Everything the toolbar's search box should match against, per row. */
  searchable?: (row: T) => readonly (string | number | null | undefined)[];
  /**
   * Value behind a `filter[column][key]` filter. Return an array for a column
   * a row can hold several of — a visit's tests, say — and the row matches if
   * any one of them does.
   */
  column?: (row: T, key: string) => unknown;
  /** ISO date behind a `filter[range][date][key]` filter. */
  date?: (row: T, key: string) => string | null | undefined;
  /** Sort comparators by column key, for sortable headers. */
  sorters?: Record<string, (a: T, b: T) => number>;
  /** Order when the query names no sort. */
  defaultSort?: (a: T, b: T) => number;
  /** Page size when the query names none. Matches the shared pager's steps. */
  defaultLimit?: number;
}

const normalize = (value: unknown): string =>
  String(value ?? '')
    .toLowerCase()
    // Arabic search is unusable if a typed alef has to match the stored one
    // exactly: أحمد, إحمد and احمد are the same patient to everybody but a
    // string comparison. Diacritics get the same treatment.
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ً-ْـ]/g, '')
    .trim();

/**
 * Match one column value against a filter.
 *
 * Both sides can be plural: the filter arrives from the URL as CSV (`1,2`,
 * the backend's `whereIn` convention), and the row's own value may be a list —
 * so this is an intersection test, not an equality one.
 */
function matchesColumn(actual: unknown, expected: unknown): boolean {
  const wanted = String(expected ?? '');
  if (!wanted) return true;

  const options = wanted.split(',').map((option) => option.trim());
  const values = Array.isArray(actual)
    ? actual.map((value) => String(value ?? ''))
    : [String(actual ?? '')];

  return options.some((option) => values.includes(option));
}

function withinRange(value: string | null | undefined, range: { from?: string; to?: string }): boolean {
  if (!value) return false;
  // Compared as calendar days: a visit at 21:00 must fall inside a range whose
  // "to" is that same date, which a raw ISO string comparison would exclude.
  const day = value.slice(0, 10);
  if (range.from && day < range.from.slice(0, 10)) return false;
  if (range.to && day > range.to.slice(0, 10)) return false;
  return true;
}

/** Apply a query to rows and shape the result the way the table expects. */
export function localPage<T>(
  rows: readonly T[],
  query: ListQuery,
  options: LocalListOptions<T> = {},
): Paginated<T> {
  let result = [...rows];

  const term = typeof query.search === 'string' ? normalize(query.search) : '';
  if (term && options.searchable) {
    const words = term.split(/\s+/).filter(Boolean);
    result = result.filter((row) => {
      const haystack = options
        .searchable!(row)
        .map((part) => normalize(part))
        .join(' ');
      // Every word must appear somewhere, in any order — "ahmed 0100" finds a
      // patient by name and phone at once.
      return words.every((word) => haystack.includes(word));
    });
  }

  for (const [key, value] of Object.entries(query.columns ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    result = result.filter((row) => matchesColumn(options.column?.(row, key), value));
  }

  for (const [key, range] of Object.entries(query.ranges ?? {})) {
    if (!range?.from && !range?.to) continue;
    result = result.filter((row) => withinRange(options.date?.(row, key), range));
  }

  const sorter = query.sort ? options.sorters?.[query.sort.key] : undefined;
  if (sorter) {
    result.sort(sorter);
    if (query.sort?.type === 'desc') result.reverse();
  } else if (options.defaultSort) {
    result.sort(options.defaultSort);
  }

  const total = result.length;
  const per = Math.max(1, query.limit ?? options.defaultLimit ?? 25);
  const pages = Math.max(1, Math.ceil(total / per));
  // A page number left over in the URL after a filter narrowed the list would
  // otherwise show an empty table with rows sitting on page 1.
  const current = Math.min(Math.max(1, query.page ?? 1), pages);
  const start = (current - 1) * per;
  const items = result.slice(start, start + per);

  return {
    items,
    pagination: {
      mode: 'full',
      from: total === 0 ? 0 : start + 1,
      to: total === 0 ? 0 : start + items.length,
      per,
      total,
      current,
      path: '',
    },
  };
}

/**
 * A live `fetch` for `provideDataTable`: re-runs the query whenever the
 * underlying collection changes.
 */
export function localList<S, T>(
  source: Observable<readonly S[]>,
  query: ListQuery,
  project: (rows: readonly S[]) => readonly T[],
  options: LocalListOptions<T> = {},
): Observable<Paginated<T>> {
  return source.pipe(map((rows) => localPage(project(rows), query, options)));
}
