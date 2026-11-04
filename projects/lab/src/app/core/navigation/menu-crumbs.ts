import { Route, Routes } from '@angular/router';
import { pageHead, PageHeadData } from '@space/ui';

import { MenuDefinition, MENUS, menuLinks } from './menus';

/**
 * Puts its MENU PAGE first in the trail of every screen a menu lists —
 * `Settings › Users`, `Catalogue › Tests › Deleted` — so a screen that no
 * longer has a sidebar entry of its own still leads back to the page it is on.
 *
 * Read off the routes rather than written into each: a route whose trail
 * starts at a screen of a menu is that menu's, and so are its sub-pages, whose
 * trails start at the same screen. A screen added to a menu gets the crumb
 * without its route being touched.
 */
export function withMenuCrumbs(routes: Routes): Routes {
  const menuOf = new Map<string, MenuDefinition>();
  for (const menu of Object.values(MENUS)) {
    for (const link of menuLinks(menu)) menuOf.set(link.link, menu);
  }

  const visit = (route: Route): Route => {
    const children = route.children?.map(visit);
    const head = route.data?.['pageHead'] as PageHeadData | undefined;
    const first = head?.crumbs[0]?.link;
    const menu = first === undefined ? undefined : menuOf.get(pathOf(first));
    if (!menu || !head) return children ? { ...route, children } : route;
    return {
      ...route,
      ...(children ? { children } : {}),
      data: { ...route.data, ...pageHead({ ...head, crumbs: [{ labelKey: menu.titleKey, link: [menu.path] }, ...head.crumbs] }) },
    };
  };
  return routes.map(visit);
}

/** A crumb's link as one path: `['/users']` → `/users`. */
function pathOf(link: string | readonly string[]): string {
  const parts = typeof link === 'string' ? [link] : link;
  return `/${parts.join('/')}`.replace(/\/{2,}/g, '/');
}

/** The route of a menu's own page. */
export function menuRoute(menu: MenuDefinition): Route {
  return {
    path: menu.path.replace(/^\//, ''),
    data: { menu: menu.id, ...pageHead({ crumbs: [{ labelKey: menu.titleKey }], descriptionKey: menu.descriptionKey }) },
    loadComponent: () => import('../../shared/menu-page/menu-page').then((m) => m.MenuPage),
  };
}
