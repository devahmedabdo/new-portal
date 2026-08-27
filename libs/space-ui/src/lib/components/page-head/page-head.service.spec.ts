import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { PageHeadService, pageHead } from './page-head.service';

@Component({ template: '' })
class Blank {}

const ROUTES = [
  {
    path: 'tickets',
    component: Blank,
    data: pageHead({ crumbs: [{ labelKey: 'tickets.title', link: ['/tickets'] }] }),
  },
  {
    path: 'tickets/:id',
    component: Blank,
    data: pageHead({ crumbs: [{ labelKey: 'tickets.title', link: ['/tickets'] }] }),
  },
  { path: 'plain', component: Blank },
];

describe('PageHeadService', () => {
  let service: PageHeadService;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter(ROUTES)] });
    service = TestBed.inject(PageHeadService);
    router = TestBed.inject(Router);
  });

  /**
   * Regression: the router subscription used to live in a field initializer,
   * where `startWith` made it read synchronously mid-construction — before
   * `dynamicLabel` existed. Constructing the service threw.
   */
  it('constructs without touching fields that do not exist yet', () => {
    expect(service).toBeTruthy();
    expect(service.dynamicLabel()).toBeNull();
    expect(service.items()).toEqual([]);
  });

  it('reads the active route’s crumbs', async () => {
    await router.navigate(['/tickets']);
    expect(service.items().map((c) => c.labelKey)).toEqual(['tickets.title']);
  });

  it('falls back to no head on a route that declares none', async () => {
    await router.navigate(['/plain']);
    expect(service.items()).toEqual([]);
    expect(service.pageTitle()).toBeNull();
  });

  it('takes the title from the last crumb', async () => {
    await router.navigate(['/tickets']);
    expect(service.pageTitle()).toBe('tickets.title');
  });

  it('lets a page name its own record, and prefers that for the title', async () => {
    await router.navigate(['/tickets/7']);
    service.dynamicLabel.set('#7');
    expect(service.pageTitle()).toBe('#7');
  });

  /**
   * The head is rendered once by the shell now, so it never unmounts between
   * screens — without this reset a detail page's record name would linger over
   * the next page while its data loaded.
   */
  it('clears the record name on navigation', async () => {
    await router.navigate(['/tickets/7']);
    service.dynamicLabel.set('#7');

    await router.navigate(['/tickets']);
    expect(service.dynamicLabel()).toBeNull();
    expect(service.pageTitle()).toBe('tickets.title');
  });
});
