import { HttpInterceptorFn } from '@angular/common/http';

/**
 * A write another tab or PC made, as the lab API announces it (`lab.changed`, the
 * lab backend's `realtime/lab-changes.interceptor.ts`): which list it moves, and
 * the visit when the server could tell. No data — each screen asks again with its
 * own filters and permissions.
 *
 * `all` is this app's own: the socket came back after a gap, and whatever was
 * announced meanwhile was missed — every live screen refreshes.
 */
export type LabArea = 'visits' | 'results' | 'payments' | 'alerts' | 'homeVisits';

export interface LabChange {
  area: LabArea | 'all';
  visitId: string | null;
  by: string | null;
  at: string;
}

const AREAS = new Set(['visits', 'results', 'payments', 'alerts', 'homeVisits']);

/** Whether a socket payload is a change this app understands. */
export function isLabChange(value: unknown): value is LabChange {
  const change = value as Partial<LabChange> | null;
  return !!change && typeof change === 'object' && typeof change.area === 'string' && AREAS.has(change.area);
}

/**
 * This tab's id, sent on every request (`x-client-id`). The server names it in
 * `lab.changed`, so the tab that made a change does not reload on its own echo —
 * it has already refreshed after its write. A uuid fits the server's pattern
 * (letters, digits, `.`, `_`, `:`, `-`, at most 64).
 */
export const CLIENT_ID = (
  globalThis.crypto?.randomUUID?.() ?? `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
).slice(0, 64);

export const clientIdInterceptor: HttpInterceptorFn = (req, next) =>
  req.url.includes('/i18n/') ? next(req) : next(req.clone({ setHeaders: { 'x-client-id': CLIENT_ID } }));
