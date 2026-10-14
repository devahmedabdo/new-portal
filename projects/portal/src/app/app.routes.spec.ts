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
 * The portal's titles, trails and descriptions moved OUT of the pages and into
 * route `data`, which is the right place for them — but it also moved them out
 * of reach of everything that used to catch a mistake. A `labelKey` is a plain
 * string in a routing file: TypeScript cannot check it, the template that
 * renders it lives in a library, and transloco answers a key it does not know
 * by echoing the key itself. A page then reads `portal.plans.description` where
 * its description should be, in production, silently.
 *
 * Two real mistakes, both made while writing this file:
 *
 * - `portal.catalogue.categories` is a NAMESPACE, not a string. Transloco
 *   returns the whole object and the page prints `[object Object]`.
 * - Six of the descriptions the routes asked for had never been written.
 *
 * Neither failed the build, and neither would fail a smoke test that only
 * renders the page — the head is rendered by the shell, from data the test's
 * router never sees.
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
   * A screen with no head renders with no title at all — the shell draws
   * nothing rather than reserving empty space, so it reads as a design choice
   * instead of an omission. These two are the choice; anything else that lands
   * here forgot.
   */
  it('leaves only the pages that draw their own title headless', () => {
    const headless = screens(routes)
      .filter(({ route }) => !route.data?.['pageHead'])
      .map(({ path }) => `/${path}`);

    expect(headless.sort()).toEqual([
      '/', // the overview: its greeting carries the operator's name
      '/auth/login',
      '/forbidden',
    ]);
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
