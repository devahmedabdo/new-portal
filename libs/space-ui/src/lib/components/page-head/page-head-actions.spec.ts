import { Component, TemplateRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { PageHeadActions } from './page-head-actions.directive';
import { PageHeadService } from './page-head.service';

@Component({
  imports: [PageHeadActions],
  template: `<ng-template pageHeadActions><span>actions</span></ng-template>`,
})
class Host {}

describe('PageHeadActions', () => {
  function host() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return { fixture, head: TestBed.inject(PageHeadService) };
  }

  it('registers its template with the head', () => {
    const { head } = host();
    expect(head.actions()).toBeTruthy();
  });

  it('clears the head when the page is destroyed', () => {
    const { fixture, head } = host();
    fixture.destroy();
    expect(head.actions()).toBeNull();
  });

  it('does not clear a template another page has already registered', () => {
    /*
     * The ordering guarantee. Angular does not promise that the outgoing page
     * is destroyed before the incoming one initialises; when it happens the
     * other way round, a blind reset on destroy would wipe the actions the new
     * page had just set.
     */
    const { fixture, head } = host();
    const incoming = {} as TemplateRef<unknown>;
    head.actions.set(incoming);

    fixture.destroy();

    expect(head.actions()).toBe(incoming);
  });
});
