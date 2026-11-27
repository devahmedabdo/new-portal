import { Route, Routes } from '@angular/router';
import { describe, expect, it } from 'vitest';

import { routes } from '../../app.routes';
import { menuRoute, withMenuCrumbs } from './menu-crumbs';
import { menuEntry, menuLitAt, MENUS, menuLinks, menuSectionEntries } from './menus';

/**
 * The menu pages, held to the routes they point at: a card that leads nowhere
 * is a blank page, and a screen without its menu in its trail is a dead end now
 * that it has no sidebar entry of its own.
 */

type Crumb = { labelKey?: string; link?: string | readonly string[] };
const crumbsOf = (route: Route | undefined) => ((route?.data?.['pageHead'] as { crumbs?: Crumb[] } | undefined)?.crumbs ?? []) as Crumb[];

/** Every route with its full path. */
function flatten(list: Routes, prefix = ''): { path: string; route: Route }[] {
  return list.flatMap((route) => {
    const path = [prefix, route.path].filter(Boolean).join('/');
    return [{ path, route }, ...flatten(route.children ?? [], path)];
  });
}
const all = flatten(routes);
const screen = (path: string) => all.find((entry) => `/${entry.path}` === path && (entry.route.loadComponent || entry.route.component))?.route;

describe('the menu pages', () => {
  for (const menu of Object.values(MENUS)) {
    it(`${menu.id}: has a page, and every card on it leads to a screen`, () => {
      expect(screen(menu.path)?.data?.['menu']).toBe(menu.id);
      const missing = menuLinks(menu).filter((link) => !screen(link.link)).map((link) => link.link);
      expect(missing).toEqual([]);
    });

    it(`${menu.id}: every screen on it has the menu first in its trail`, () => {
      const without = menuLinks(menu)
        .filter((link) => crumbsOf(screen(link.link))[0]?.labelKey !== menu.titleKey)
        .map((link) => link.link);
      expect(without).toEqual([]);
    });
  }

  it('the sub-pages of a screen on a menu lead back to it too', () => {
    expect(crumbsOf(screen('/test-definitions/deleted')).map((crumb) => crumb.labelKey)[0]).toBe(MENUS.catalogue.titleKey);
    expect(crumbsOf(screen('/expenses/deleted'))[0]?.link).toEqual(['/accounting']);
  });

  it('screens on no menu keep their trail as it was', () => {
    expect(crumbsOf(screen('/patients')).map((crumb) => crumb.labelKey)).toEqual(['lis.patients.title']);
    expect(crumbsOf(screen('/analytics'))[0]?.labelKey).toBe('lis.analytics.title');
  });

  it('a screen is on one menu only', () => {
    const seen = new Map<string, string>();
    const twice: string[] = [];
    for (const menu of Object.values(MENUS)) {
      for (const link of menuLinks(menu)) {
        if (seen.has(link.link)) twice.push(`${link.link}: ${seen.get(link.link)} and ${menu.id}`);
        seen.set(link.link, menu.id);
      }
    }
    expect(twice).toEqual([]);
  });

  it('the sidebar lights a menu on its page, its screens and their sub-pages — and nowhere else', () => {
    const settings = menuEntry(MENUS.settings);
    expect(menuLitAt('/settings', settings)).toBe(true);
    expect(menuLitAt('/users', settings)).toBe(true);
    expect(menuLitAt('/whatsapp/messages?page=2', settings)).toBe(true);
    expect(menuLitAt('/patients', settings)).toBe(false);
    expect(menuLitAt('/usersx', settings)).toBe(false);
    expect(menuLitAt('/expenses/deleted', menuEntry(MENUS.accounting))).toBe(true);
    expect(menuLitAt('/', menuEntry(MENUS.catalogue))).toBe(false);
  });

  it('Settings’ sections are sidebar entries: one per section, its screens as the submenu, lit on them', () => {
    const [laboratory, connections, data] = menuSectionEntries(MENUS.settings);
    expect([laboratory, connections, data].map((entry) => entry.name.ar)).toEqual(['الإعدادات', 'الربط', 'البيانات']);
    // Every screen of the page is in exactly one submenu.
    expect([laboratory, connections, data].flatMap((entry) => entry.submenu!.map((link) => link.link))).toEqual(
      menuLinks(MENUS.settings).map((link) => link.link),
    );
    expect(laboratory.submenu!.map((link) => link.link)).toContain('/branches');
    expect(menuLitAt('/users/deleted', laboratory)).toBe(true);
    expect(menuLitAt('/instruments', connections)).toBe(true);
    expect(menuLitAt('/instruments', laboratory)).toBe(false);
  });

  it('adds the crumb through nested routes, and only once', () => {
    const tree: Routes = [
      { path: '', children: [{ path: 'users', data: { pageHead: { crumbs: [{ labelKey: 'lis.users.title', link: ['/users'] }] } } }] },
    ];
    const once = withMenuCrumbs(tree);
    expect(crumbsOf(once[0].children![0]).map((crumb) => crumb.link)).toEqual([['/settings'], ['/users']]);
    expect(crumbsOf(withMenuCrumbs(once)[0].children![0])).toHaveLength(2);
    expect(menuRoute(MENUS.settings)).toMatchObject({ path: 'settings', data: { menu: 'settings' } });
  });
});
