import { HttpParams } from '@angular/common/http';

/** A single filter value or a CSV-able list (backend `explode(',', …)`). */
export type FilterValue = string | number | readonly (string | number)[];

/** From/to bounds for a range filter (date or time). */
export interface FilterRange {
  from?: string;
  to?: string;
}

/**
 * Canonical list-query options, serialized to the backend `HasFilter`
 * convention (`SYS_CORE/Models/Traits/HasFilter.php`):
 *
 *   ?page=2
 *   &filter[search]=x            | &filter[search][name]=x   (per-field)
 *   &filter[limit]=50
 *   &filter[sort][key]=name&filter[sort][type]=asc
 *   &filter[column][status]=1,2  | &filter[column][rel][child]=… (whereHas)
 *   &filter[fetch][id]=3,4
 *   &filter[scope][active]=1
 *   &filter[range][date][created_at][from]=…&…[to]=…
 *   &filter[range][time][opened_at][from]=…&…[to]=…
 *
 * Every key maps to one branch of `HasFilter::filter()`.
 */
export interface ListQuery {
  page?: number;
  /**
   * Free-text search. A string hits all `filterSearchCols`; a map targets
   * specific columns (`filter[search][field]=term`, per-field LIKE).
   */
  search?: string | Record<string, string>;
  /** Page size — backend caps it by `$filterLimit` (`filter[limit]`). */
  limit?: number;
  sort?: { key: string; type: 'asc' | 'desc' };
  /**
   * Column filters (`filter[column][…]`, `whereIn`). A flat value filters the
   * model's own column; a nested map filters a relation (`whereHas`):
   * `{ status: 1, branch_id: [1, 2], supplier: { country: 'SA' } }`.
   */
  columns?: Record<string, FilterValue | Record<string, FilterValue>>;
  /**
   * Fetch filters (`filter[fetch][…]`): `whereIn` on the model's `$filterFetch`
   * keys with pagination lifted — for loading specific rows by id.
   */
  fetch?: Record<string, FilterValue>;
  /**
   * Scope filters (`filter[scope][…]`): invoke a whitelisted query scope by
   * name when truthy (`{ active: true }` → `filter[scope][active]=1`).
   */
  scope?: Record<string, boolean>;
  /** Date range filters keyed by column → `filter[range][date][col]`. */
  ranges?: Record<string, FilterRange>;
  /** Time-of-day range filters keyed by column → `filter[range][time][col]`. */
  timeRanges?: Record<string, FilterRange>;
}

/** Skip empty values — null/undefined, empty string, or empty list. */
function isEmpty(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  );
}

/** CSV-encode a value for the backend's `explode(',', …)`. */
function csv(value: FilterValue): string {
  return Array.isArray(value) ? value.join(',') : String(value);
}

/** A nested child-relation map, vs a flat scalar/list column value. */
function isChildMap(value: unknown): value is Record<string, FilterValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function setRange(params: HttpParams, base: string, range: FilterRange): HttpParams {
  if (range.from) params = params.set(`${base}[from]`, range.from);
  if (range.to) params = params.set(`${base}[to]`, range.to);
  return params;
}

export function listQueryParams(query: ListQuery = {}): HttpParams {
  let params = new HttpParams();

  if (query.page) params = params.set('page', query.page);
  if (query.limit) params = params.set('filter[limit]', query.limit);

  if (typeof query.search === 'string') {
    if (query.search) params = params.set('filter[search]', query.search);
  } else if (query.search) {
    for (const [field, term] of Object.entries(query.search)) {
      if (!isEmpty(term)) params = params.set(`filter[search][${field}]`, term);
    }
  }

  if (query.sort) {
    params = params
      .set('filter[sort][key]', query.sort.key)
      .set('filter[sort][type]', query.sort.type);
  }

  for (const [column, value] of Object.entries(query.columns ?? {})) {
    if (isEmpty(value)) continue;
    if (isChildMap(value)) {
      for (const [child, childValue] of Object.entries(value)) {
        if (!isEmpty(childValue)) {
          params = params.set(`filter[column][${column}][${child}]`, csv(childValue));
        }
      }
    } else {
      params = params.set(`filter[column][${column}]`, csv(value));
    }
  }

  for (const [column, value] of Object.entries(query.fetch ?? {})) {
    if (!isEmpty(value)) params = params.set(`filter[fetch][${column}]`, csv(value));
  }

  for (const [name, enabled] of Object.entries(query.scope ?? {})) {
    if (enabled) params = params.set(`filter[scope][${name}]`, 1);
  }

  for (const [column, range] of Object.entries(query.ranges ?? {})) {
    params = setRange(params, `filter[range][date][${column}]`, range);
  }

  for (const [column, range] of Object.entries(query.timeRanges ?? {})) {
    params = setRange(params, `filter[range][time][${column}]`, range);
  }

  return params;
}
