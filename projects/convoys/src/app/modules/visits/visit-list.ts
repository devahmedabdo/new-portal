/**
 * How a `provideDataTable` query is matched against visits.
 *
 * Shared by the patient list, the lab worklist and the printed/exported views
 * so that "what is on screen" and "what comes out of the printer" are the same
 * set of rows under the same filters.
 */
import { ListQuery, Paginated } from '@space/core-http';

import { LocalListOptions, localPage } from '../../core/data/local-list';
import { Visit } from '../../core/data/models';
import { visitTotals } from '../../core/data/money';

/** Filter key for the convoy scope; handled outside `localPage`. */
export const CONVOY_SCOPE = 'convoy';

/** Value of that filter meaning "every convoy, not just the current one". */
export const ALL_CONVOYS = 'all';

export const VISIT_LIST: LocalListOptions<Visit> = {
  searchable: (visit) => [visit.code, visit.name, visit.phone, visit.doctor],
  column: (visit, key) => {
    switch (key) {
      case 'payment':
        return visitTotals(visit).state;
      case 'delivery':
        return String(visit.delivered);
      // Plural: the visit matches if ANY of its tests is the one asked for.
      // This is what lets the bench pull "everyone who needs a CBC" out of the
      // worklist and run that batch together.
      case 'test':
        return visit.tests.map((test) => test.code);
      default:
        return '';
    }
  },
  date: (visit, key) => (key === 'createdAt' ? visit.createdAt : null),
  sorters: {
    code: (a, b) => a.code - b.code,
    name: (a, b) => a.name.localeCompare(b.name),
    createdAt: (a, b) => (a.createdAt < b.createdAt ? -1 : 1),
    total: (a, b) => visitTotals(a).net - visitTotals(b).net,
    due: (a, b) => visitTotals(a).due - visitTotals(b).due,
  },
  // Newest first: the desk works from the person who just walked away.
  defaultSort: (a, b) => (a.createdAt < b.createdAt ? 1 : -1),
};

/** Narrow to the chosen convoy — the active one unless the filter says otherwise. */
export function scopeToConvoy(
  visits: readonly Visit[],
  scope: unknown,
  activeConvoyId: string | null,
): readonly Visit[] {
  if (scope === ALL_CONVOYS) return visits;
  const wanted = scope ? String(scope) : activeConvoyId;
  return wanted ? visits.filter((visit) => visit.convoyId === wanted) : [];
}

/**
 * Run a visit query end to end: convoy scope first, then everything the shared
 * list machinery understands. The scope key is stripped before `localPage`
 * sees it — it is not a column on a visit.
 */
export function pageVisits(
  visits: readonly Visit[],
  query: ListQuery,
  activeConvoyId: string | null,
): Paginated<Visit> {
  const { [CONVOY_SCOPE]: scope, ...columns } = query.columns ?? {};
  return localPage(scopeToConvoy(visits, scope, activeConvoyId), { ...query, columns }, VISIT_LIST);
}
