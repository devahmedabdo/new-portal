import { HttpParams } from '@angular/common/http';
import { FilterValue, ListQuery } from './list-query';

/**
 * Serializes a canonical `ListQuery` to the Space LIS list convention:
 *
 *   ?page=2
 *   &limit=50
 *   &search=ahmed
 *   &sort=-createdAt            (leading `-` = descending, CSV for multi-key)
 *   &status=active              (equality)
 *   &status[in]=active,inactive (list)
 *   &createdAt[gte]=2026-01-01  (range)
 *   &name.ar=أحمد               (nested field, dot notation)
 *
 * The LIS backend whitelists filterable fields per module and silently drops
 * anything else, so an unsupported filter degrades to an unfiltered list
 * rather than an error.
 */

/** Operators the LIS query parser accepts in bracket syntax. */
export type LisOperator = 'gt' | 'gte' | 'lt' | 'lte' | 'ne' | 'in' | 'nin' | 'regex' | 'exists';

/** Backend caps: `limit` at 100, `in`/`nin` lists at 500 entries. */
const MAX_LIMIT = 100;
const MAX_LIST = 500;
/** `search` is capped at 100 characters server-side. */
const MAX_SEARCH = 100;

function isEmpty(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  );
}

function csv(value: FilterValue): string {
  return Array.isArray(value) ? value.slice(0, MAX_LIST).join(',') : String(value);
}

function isChildMap(value: unknown): value is Record<string, FilterValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A filter value carrying its own operator — `{ op: 'gte', value: 5 }`. Filter
 * controls emit this when equality is not what they mean.
 */
export interface LisOperatorValue {
  op: LisOperator;
  value: FilterValue | boolean;
}

function isOperatorValue(value: unknown): value is LisOperatorValue {
  return isChildMap(value) && 'op' in value && 'value' in value;
}

/** `{ key: 'createdAt', type: 'desc' }` → `-createdAt`. */
function sortToken(sort: NonNullable<ListQuery['sort']>): string {
  return sort.type === 'desc' ? `-${sort.key}` : sort.key;
}

export function lisQueryParams(query: ListQuery = {}): HttpParams {
  let params = new HttpParams();

  if (query.page && query.page > 1) params = params.set('page', query.page);
  if (query.limit) params = params.set('limit', Math.min(query.limit, MAX_LIMIT));

  if (typeof query.search === 'string') {
    const term = query.search.trim().slice(0, MAX_SEARCH);
    if (term) params = params.set('search', term);
  } else if (query.search) {
    // Per-field search has no LIS equivalent — the first non-empty term wins
    // as the global `search`, which is what the backend does with it anyway.
    const term = Object.values(query.search).find((value) => !isEmpty(value));
    if (term) params = params.set('search', String(term).slice(0, MAX_SEARCH));
  }

  if (query.sort) params = params.set('sort', sortToken(query.sort));

  // ----- column filters ------------------------------------------------------
  for (const [field, value] of Object.entries(query.columns ?? {})) {
    if (isEmpty(value)) continue;

    if (isOperatorValue(value)) {
      params = params.set(`${field}[${value.op}]`, csv(value.value as FilterValue));
      continue;
    }
    if (Array.isArray(value)) {
      params = params.set(`${field}[in]`, csv(value));
      continue;
    }
    if (isChildMap(value)) {
      // Relation filter → dot notation (`insuranceCompany.code=INS01`).
      for (const [child, childValue] of Object.entries(value)) {
        if (isEmpty(childValue)) continue;
        params = params.set(
          `${field}.${child}`,
          Array.isArray(childValue) ? csv(childValue) : String(childValue),
        );
      }
      continue;
    }
    params = params.set(field, String(value));
  }

  // ----- `fetch` (load specific rows by id) → `field[in]` ---------------------
  for (const [field, value] of Object.entries(query.fetch ?? {})) {
    if (!isEmpty(value)) params = params.set(`${field}[in]`, csv(value));
  }

  // ----- scopes: LIS has no scope concept; `deleted`/`status` map directly ----
  for (const [name, enabled] of Object.entries(query.scope ?? {})) {
    if (enabled) params = params.set(name, 'true');
  }

  // ----- ranges → [gte] / [lte] ----------------------------------------------
  for (const [field, range] of Object.entries({ ...query.ranges, ...query.timeRanges })) {
    if (range?.from) params = params.set(`${field}[gte]`, range.from);
    if (range?.to) params = params.set(`${field}[lte]`, range.to);
  }

  return params;
}
