/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

import { LOOKUP_API_URLS } from './app.config';

/**
 * Every `<sa-select api="…">` in the app resolves to a registered URL.
 *
 * ## Why this guard exists
 *
 * `CacheService.get_data` looks the `api` name up in `api_urls` in
 * `app.config.ts`. A name that is not there throws "No cache api url
 * registered" — and `sa-select` catches that into its `fetch_failed` output,
 * which nothing subscribes to.
 *
 * So the failure mode is: **the picker renders empty.** No error, no console
 * warning, no failed request in the network tab, nothing in a build and nothing
 * in a type-check. It reads as "there is no data yet" rather than as a bug —
 * which is precisely how thirteen pickers (production lines, machines, stages,
 * partners, sales orders, lots, cutting patterns and the rest) were all
 * unusable at once, unnoticed until somebody tried to raise a production order.
 *
 * That is the same shape as this codebase's other silent registries: a
 * permission code missing from the catalogue, a module missing from
 * `ExportRepositoryRegistry`, an option missing from `resolveLookupConfig`, a
 * driver missing from `ATTENDANCE_SOURCES`. Each disables a feature quietly
 * when forgotten, and each is worth a test that reads the SOURCE rather than
 * the runtime.
 *
 * ## It reads the files through `import.meta.glob`
 *
 * Vite's raw import, so it works in the browser test environment with no node
 * APIs. Scanning the templates means a new picker fails this the moment it is
 * written, rather than when somebody opens the screen — booting the app to ask
 * would only cover the screens a test happened to visit.
 */

/** Every template in the app, as raw text. */
const TEMPLATES = import.meta.glob('./**/*.html', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** The `api="…"` names templates ask for, and where each came from. */
function usedApiNames(): Map<string, string[]> {
  const used = new Map<string, string[]>();

  for (const [path, html] of Object.entries(TEMPLATES)) {
    for (const match of html.matchAll(/api="([a-z0-9-]+)"/g)) {
      const name = match[1];
      const where = used.get(name) ?? [];
      where.push(path);
      used.set(name, where);
    }
  }

  return used;
}

/**
 * The keys registered in `provideCache`'s `api_urls`.
 *
 * The real VALUE, imported. The first version of this parsed `app.config.ts`
 * as text through a raw glob, and it PASSED with a key deliberately deleted —
 * the build had cached the raw import, so the guard was checking a stale copy
 * of the very thing it guards. A value cannot go stale that way, which is why
 * the map is exported from the config rather than read out of it.
 */
function registeredApiNames(): Set<string> {
  return new Set(Object.keys(LOOKUP_API_URLS));
}

describe('every select-backed lookup is registered', () => {
  it('finds the templates and the registry at all', () => {
    /*
     * A positive control, and it is not decoration.
     *
     * If the scan silently found nothing — a moved folder, a renamed attribute,
     * a glob that stopped matching — the real assertion below would pass while
     * testing precisely nothing. That is the failure this whole file exists to
     * prevent, so it must not be the failure this file has.
     */
    expect(Object.keys(TEMPLATES).length).toBeGreaterThan(20);
    expect(usedApiNames().size).toBeGreaterThan(10);
    expect(registeredApiNames().size).toBeGreaterThan(10);
  });

  it('registers a URL for every api name a template uses', () => {
    const registered = registeredApiNames();
    const used = usedApiNames();

    const missing = [...used.entries()]
      .filter(([name]) => !registered.has(name))
      // Named with the file, so the fix is copy-paste rather than a hunt.
      .map(([name, where]) => `${name}  (${where[0]})`);

    expect(missing).toEqual([]);
  });

  it('has no registered name that nothing uses', () => {
    /*
     * The other direction, and it is worth having.
     *
     * A registered name nothing asks for is dead weight — usually a picker that
     * was renamed or removed, leaving a URL pointing at an endpoint that may no
     * longer exist. Cheap to keep honest while the list is small.
     */
    const registered = registeredApiNames();
    const used = new Set(usedApiNames().keys());

    const orphaned = [...registered].filter((name) => !used.has(name));

    expect(orphaned).toEqual([]);
  });
});
