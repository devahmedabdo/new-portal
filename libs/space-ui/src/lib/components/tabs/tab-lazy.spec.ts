import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';

import { Tab, TabContent } from './tab/tab';
import { Tabs } from './tabs';

/** Counts its own construction, standing in for a panel that fetches on init. */
let built: string[] = [];

@Component({ selector: 'app-panel-one', template: 'one' })
class PanelOne {
  constructor() {
    built.push('one');
  }
}

@Component({ selector: 'app-panel-two', template: 'two' })
class PanelTwo {
  constructor() {
    built.push('two');
  }
}

@Component({
  imports: [Tabs, Tab, TabContent, PanelOne, PanelTwo],
  template: `
    <sa-tabs [render_if_active]="true">
      <tab label="One">
        <ng-template tabContent><app-panel-one></app-panel-one></ng-template>
      </tab>
      <tab label="Two">
        <ng-template tabContent><app-panel-two></app-panel-two></ng-template>
      </tab>
    </sa-tabs>
  `,
})
class LazyHost {}

@Component({
  imports: [Tabs, Tab, PanelOne, PanelTwo],
  template: `
    <sa-tabs [render_if_active]="true">
      <tab label="One"><app-panel-one></app-panel-one></tab>
      <tab label="Two"><app-panel-two></app-panel-two></tab>
    </sa-tabs>
  `,
})
class ProjectedHost {}

/**
 * A tab panel that fetches on construction must not fetch until its tab is
 * opened. `render_if_active` alone does not give that: projected content is
 * created with the `<tab>` host whatever the outlet does with it later.
 */
describe('tab content laziness', () => {
  beforeEach(() => {
    built = [];
  });

  it('builds only the active panel when content is a tabContent template', async () => {
    await TestBed.configureTestingModule({
      imports: [LazyHost],
      providers: [provideSpaceUiTesting()],
    }).compileComponents();

    const fixture = TestBed.createComponent(LazyHost);
    await fixture.whenStable();

    expect(built).toEqual(['one']);
  });

  it('builds the opened panel when its tab becomes active', async () => {
    await TestBed.configureTestingModule({
      imports: [LazyHost],
      providers: [provideSpaceUiTesting()],
    }).compileComponents();

    const fixture = TestBed.createComponent(LazyHost);
    await fixture.whenStable();

    const buttons = fixture.nativeElement.querySelectorAll('button');
    (buttons[1] as HTMLElement).click();
    await fixture.whenStable();

    expect(built).toEqual(['one', 'two']);
  });

  it('builds every panel when content is projected — the trap this exists for', async () => {
    await TestBed.configureTestingModule({
      imports: [ProjectedHost],
      providers: [provideSpaceUiTesting()],
    }).compileComponents();

    const fixture = TestBed.createComponent(ProjectedHost);
    await fixture.whenStable();

    // Both, though only one tab is showing: projected content is created
    // with its host. This is the behaviour `tabContent` opts out of.
    expect(built).toEqual(['one', 'two']);
    expect(fixture.nativeElement.textContent).toContain('one');
  });
});
