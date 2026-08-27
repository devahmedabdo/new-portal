/**
 * Backend list responses come in three shapes; the frontend normalizes them
 * into `Paginated<T>` (a discriminated `pagination`, or `null` when absent):
 *
 *  - PLAIN list — a direct array or `{ <key>: [...] }`        → pagination: null
 *  - `paginate()`      `{ items, pagination:{from,to,per,total,current,path} }` → mode 'full'
 *  - `simplePaginate()` `{ items, pagination:{per,current_page,has_more,next/prev_page_url} }` → mode 'simple'
 *
 * (cursor pagination — infinite scroll — is a separate concern, not handled here.)
 */

/** `paginate()`: page numbers, jump-to-page and a total/range count. */
export interface FullPagination {
  mode: 'full';
  from: number | null;
  to: number | null;
  per: number;
  total: number;
  current: number;
  path: string;
}

/** `simplePaginate()`: prev/next only — no total, no page count. */
export interface SimplePagination {
  mode: 'simple';
  per: number;
  current: number;
  hasMore: boolean;
  hasPrev: boolean;
}

export type Pagination = FullPagination | SimplePagination;

export interface Paginated<T> {
  items: T[];
  /** null = a plain list with no pagination metadata. */
  pagination: Pagination | null;
}

/** Raw response from the backend `pagination` block (all flavors, optional). */
interface RawPagination {
  per?: number;
  // full (paginate)
  from?: number | null;
  to?: number | null;
  total?: number;
  current?: number;
  path?: string;
  // simple (simplePaginate)
  current_page?: number;
  has_more?: boolean;
  next_page_url?: string | null;
  prev_page_url?: string | null;
  // Space LIS: `{ total, page, limit, pages }` — page numbers, no from/to.
  page?: number;
  limit?: number;
  pages?: number;
}

/** Raw list shapes `normalizeList` accepts. */
export type RawListResponse<T> =
  | T[]
  | ({ items?: T[]; data?: T[]; pagination?: RawPagination | null } & Record<string, unknown>);

/**
 * Normalize any backend list shape into `Paginated<T>`. `itemsKey` overrides
 * where the array lives (default: `items`, then `data`); a direct array or a
 * keyed list with no `pagination` block yields `pagination: null`.
 */
export function normalizeList<T>(raw: unknown, itemsKey?: string): Paginated<T> {
  if (Array.isArray(raw)) return { items: raw as T[], pagination: null };

  const obj = (raw ?? {}) as Record<string, unknown>;
  const items = ((itemsKey ? obj[itemsKey] : undefined) ??
    obj['items'] ??
    obj['data'] ??
    []) as T[];

  const p = obj['pagination'] as RawPagination | null | undefined;
  if (!p) return { items, pagination: null };

  // Space LIS `{ total, page, limit, pages }` — derive the from/to range the
  // pager displays, which this flavor does not send.
  if (p.page !== undefined && p.limit !== undefined) {
    const per = Number(p.limit) || items.length || 0;
    const current = Number(p.page) || 1;
    const total = Number(p.total ?? items.length ?? 0);
    const from = total === 0 ? 0 : (current - 1) * per + 1;
    return {
      items,
      pagination: {
        mode: 'full',
        from,
        to: total === 0 ? 0 : Math.min(from + items.length - 1, total),
        per,
        total,
        current,
        path: '',
      },
    };
  }

  const per = Number(p.per) || items.length || 0;

  // simplePaginate carries no `total` — it has has_more / *_page_url instead.
  if (p.total === undefined && (p.has_more !== undefined || p.next_page_url !== undefined)) {
    const current = Number(p.current_page ?? p.current ?? 1);
    return {
      items,
      pagination: {
        mode: 'simple',
        per,
        current,
        hasMore: !!p.has_more || !!p.next_page_url,
        hasPrev: current > 1 || !!p.prev_page_url,
      },
    };
  }

  return {
    items,
    pagination: {
      mode: 'full',
      from: p.from ?? null,
      to: p.to ?? null,
      per,
      total: Number(p.total ?? items.length ?? 0),
      current: Number(p.current ?? p.current_page ?? 1),
      path: String(p.path ?? ''),
    },
  };
}
