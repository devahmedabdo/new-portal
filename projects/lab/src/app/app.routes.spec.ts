import { Route, Routes } from '@angular/router';
import { describe, expect, it } from 'vitest';

import arBundle from '../../public/i18n/ar.json';
import enBundle from '../../public/i18n/en.json';
import { routes } from './app.routes';

/**
 * Every head a route declares names a key that exists, in both bundles.
 *
 * ## Why this guard exists
 *
 * The lab app's titles and trails moved OUT of the pages and into route `data`,
 * which is the right place for them — `<app-page-head>` is rendered once by the
 * layout, above the outlet, so it cannot read a route-level provider. But the
 * move also took them out of reach of everything that used to catch a mistake.
 * A `labelKey` is a plain string in a routing file: TypeScript cannot check it,
 * the template that renders it lives in a library, and transloco answers a key
 * it does not know by echoing the key itself. A page then shows
 * `lis.patients.title` where its title should be, in production, silently.
 *
 * A smoke test does not catch it either: the head is rendered by the layout,
 * from data the test's own router never sees.
 */

/** What a route's `data.pageHead` looks like once declared. */
interface DeclaredHead {
  crumbs?: readonly { labelKey?: string; label?: string; link?: string | readonly string[] }[];
  descriptionKey?: string;
  showBreadcrumb?: boolean;
  deleted?: { link: string | readonly string[]; perm?: string; labelKey?: string };
}

/** One route and the head it declares, flattened out of the tree. */
interface HeadOnRoute {
  path: string;
  head: DeclaredHead;
}

/** Walks the route tree, keeping the full path of anything that declares a head. */
function declaredHeads(list: Routes, prefix = ''): HeadOnRoute[] {
  const found: HeadOnRoute[] = [];

  for (const route of list) {
    const path = [prefix, route.path].filter((part) => part).join('/');
    const head = route.data?.['pageHead'] as DeclaredHead | undefined;
    if (head) found.push({ path, head });
    if (route.children) found.push(...declaredHeads(route.children, path));
  }

  return found;
}

/** Every routed screen, whether or not it named itself. */
function screens(list: Routes, prefix = ''): { path: string; route: Route }[] {
  const found: { path: string; route: Route }[] = [];

  for (const route of list) {
    const path = [prefix, route.path].filter((part) => part).join('/');
    if (route.loadComponent) found.push({ path, route });
    if (route.children) found.push(...screens(route.children, path));
  }

  return found;
}

/** The value at a dotted key, or undefined — the same walk transloco does. */
function at(bundle: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((value, part) => {
    if (value && typeof value === 'object') return (value as Record<string, unknown>)[part];
    return undefined;
  }, bundle);
}

/** Every key the heads ask for, with the route that asks, so a failure names it. */
function keysAsked(): { key: string; where: string }[] {
  const asked: { key: string; where: string }[] = [];

  for (const { path, head } of declaredHeads(routes)) {
    const where = `/${path}`;
    for (const crumb of head.crumbs ?? []) {
      if (crumb.labelKey) asked.push({ key: crumb.labelKey, where });
    }
    if (head.descriptionKey) asked.push({ key: head.descriptionKey, where });
    // The button falls back to the shared label when the route names none.
    if (head.deleted) asked.push({ key: head.deleted.labelKey ?? 'common.deletedRecords', where });
  }

  return asked;
}

describe('the heads the routes declare', () => {
  it('asks for keys that exist, and are strings, in both bundles', () => {
    const missing: string[] = [];

    for (const { key, where } of keysAsked()) {
      for (const [lang, bundle] of [
        ['en', enBundle],
        ['ar', arBundle],
      ] as const) {
        const value = at(bundle, key);
        if (typeof value === 'string' && value.trim()) continue;
        // A namespace is the quiet one: present, and printed as [object Object].
        const what = value === undefined ? 'missing' : `is a ${typeof value}`;
        missing.push(`${lang}: ${key} ${what} (${where})`);
      }
    }

    expect(missing).toEqual([]);
  });

  /*
   * A screen with no head renders with no title at all — the layout draws
   * nothing rather than reserving empty space, so it reads as a design choice
   * instead of an omission. These two are the choice; anything else that
   * lands here forgot. (The printed report used to be a third, and opening it
   * from a visit left nothing on screen to go back with.)
   */
  it('leaves only the pages that draw their own title headless', () => {
    const headless = screens(routes)
      .filter(({ route }) => !route.data?.['pageHead'])
      .map(({ path }) => `/${path}`);

    expect(headless.sort()).toEqual([
      '/', // the lab landing screen: its greeting and tiles are the heading
      '/forbidden',
      // A patient's pages, before the shell: their own frame carries the lab's name.
      '/patient',
      '/patient/home-visit',
      '/patient/results',
      '/r/:token',
    ]);
  });

  /*
   * The last crumb is the page's `<h1>`, so a trail that ends on a LINK to the
   * screen you are already on is right, and one that ends on the parent is a
   * page titled after its section.
   */
  it('ends every trail on the screen itself', () => {
    for (const { path, head } of declaredHeads(routes)) {
      const last = head.crumbs?.[head.crumbs.length - 1];
      expect(last?.labelKey ?? last?.label, `/${path} has an empty trail`).toBeTruthy();
    }
  });

  /* A bin button that points nowhere is worse than none: it looks available. */
  it('points every deleted-records button at a route that exists', () => {
    const paths = new Set(screens(routes).map(({ path }) => `/${path}`));

    for (const { head, path } of declaredHeads(routes)) {
      if (!head.deleted) continue;
      const link = Array.isArray(head.deleted.link)
        ? head.deleted.link.join('/')
        : String(head.deleted.link);
      expect(paths, `/${path} sends its bin to ${link}`).toContain(link);
    }
  });
});

/**
 * The guards are ON the routes.
 *
 * ## The bug this exists for
 *
 * The app shipped with permission guards and no AUTHENTICATION guard. The two
 * answer different questions: a permission guard asks "may this user see this
 * screen", so a route that asks for no permission — the home screen, and every
 * screen whose route carries none — opened to anyone who typed its URL, chrome
 * and all, with a stream of 401s behind it.
 *
 * Checked here rather than by driving the router, because the failure was a
 * guard that was never attached. The route table is the thing to assert on, and
 * this file already has it in hand. Where the guards SEND a visitor is pinned
 * in `core/auth/auth.guard.spec.ts`.
 */
describe('nothing opens signed out', () => {
  const shell = routes.find((route: Route) => route.path === '');
  const auth = routes.find((route: Route) => route.path === 'auth');

  it('gates the whole shell', () => {
    expect(shell, 'the shell route disappeared').toBeTruthy();
    expect(shell!.canMatch ?? []).toHaveLength(1);
  });

  it('gates it with canMatch, so a refused route never fetches its chunk', () => {
    // `canActivate` runs after the lazy chunk is downloaded. A signed-out
    // visitor should not be pulling the visits screen down the wire at all.
    expect(shell!.canActivate ?? []).toHaveLength(0);
  });

  it('keeps a signed-in user off the login screen', () => {
    expect(auth, 'the auth route disappeared').toBeTruthy();
    expect(auth!.canMatch ?? []).toHaveLength(1);
  });

  /*
   * The one that shipped broken. `path: ''` matches the START of every url, so
   * the router tries the shell for `/auth/login` as well — and runs
   * `authGuard` on it. With the shell first, a signed-out visitor was sent to
   * `/auth/login`, which tried the shell, which sent them to `/auth/login`, for
   * ever: the page never drew, nothing was logged, and the tab sat on a blank
   * page with its main thread busy.
   *
   * Asserted on the table rather than by navigating, deliberately: a redirect
   * loop does not fail a router test, it HANGS it — which is how this first
   * showed up, and was mistaken for a broken test.
   */
  it('puts the login route BEFORE the shell, or the guard redirects in a loop', () => {
    const authIndex = routes.findIndex((route: Route) => route.path === 'auth');
    const shellIndex = routes.findIndex((route: Route) => route.path === '');
    expect(authIndex).toBeGreaterThanOrEqual(0);
    expect(authIndex, '`auth` must come before the `path: ""` shell').toBeLessThan(shellIndex);
  });

  it('sends an unknown URL somewhere a guard can judge it', () => {
    // Without this an unknown URL matched no route at all: a blank page and a
    // router error, where the login screen belongs.
    const wildcard = routes[routes.length - 1];
    expect(wildcard.path, 'the ** route must come last, or it swallows /auth').toBe('**');
    expect(wildcard.redirectTo).toBe('');
  });
});
