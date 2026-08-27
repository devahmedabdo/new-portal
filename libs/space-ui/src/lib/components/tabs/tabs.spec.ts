import { Component, viewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of } from 'rxjs';

import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';
import { Tab } from './tab/tab';
import { Tabs } from './tabs';

@Component({
  imports: [Tabs, Tab],
  template: `
    <sa-tabs>
      <tab label="One" url="one">1</tab>
      <tab label="Two" url="two">2</tab>
      <tab label="Three" url="three">3</tab>
    </sa-tabs>
  `,
})
class Host {
  readonly tabs = viewChild.required(Tabs);
}

describe('Tabs', () => {
  let component: Tabs;
  let fixture: ComponentFixture<Tabs>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Tabs],
      providers: [provideSpaceUiTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(Tabs);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('Tabs deep linking', () => {
  async function host(queryParams: Record<string, string>): Promise<ComponentFixture<Host>> {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        provideSpaceUiTesting(),
        // Declared after the shared providers so it wins over `provideRouter`.
        { provide: ActivatedRoute, useValue: { queryParams: of(queryParams) } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('opens the tab named in ?tab_url= on first load', async () => {
    /*
     * The regression this pins: the match used to run inside the queryParams
     * subscription, which emits synchronously during construction — before the
     * content children exist. A deep link found nothing and fell back to tab 0.
     */
    const fixture = await host({ tab_url: 'three' });
    expect(fixture.componentInstance.tabs().active_index()).toBe(2);
  });

  it('falls back to the first tab when the url matches nothing', async () => {
    const fixture = await host({ tab_url: 'nope' });
    expect(fixture.componentInstance.tabs().active_index()).toBe(0);
  });

  it('falls back to the first tab when no tab is named', async () => {
    const fixture = await host({});
    expect(fixture.componentInstance.tabs().active_index()).toBe(0);
  });
});
