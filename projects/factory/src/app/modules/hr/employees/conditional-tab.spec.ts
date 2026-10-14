import { Component, computed, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PermissionsService, PermissionsStore } from '@space/core-permissions';
import { Tab, TabContent, Tabs } from '@space/ui';

import { provideSpaceUiTesting } from '@space/ui/testing';

/**
 * Does `<sa-tabs>` render a `<tab>` that sits inside an `@if`?
 *
 * The employee profile is the first screen in the workspace to gate a tab on a
 * permission, so it is the first to depend on the answer — and the answer is
 * YES, in all three arrangements below. `Tabs.tabs` is `contentChildren(Tab)`
 * with `descendants` defaulting to false, which looked like it would miss a tab
 * declared inside an embedded view; this spec exists because that reasoning was
 * wrong and worth pinning down rather than re-deriving.
 *
 * Kept as a regression test: every tab the strip offers must have something
 * behind it, whether it is conditional and whether its content is a lazy
 * `tabContent` template or projected directly.
 */
@Component({
  standalone: true,
  imports: [Tabs, Tab, TabContent],
  template: `
    <sa-tabs>
      <!-- 1. the arrangement every other screen uses -->
      <tab label="plain-lazy" url="a">
        <ng-template tabContent><p class="body-a">a</p></ng-template>
      </tab>

      @if (show()) {
        <!-- 2. conditional, lazy template — what the profile page needs -->
        <tab label="if-lazy" url="b">
          <ng-template tabContent><p class="body-b">b</p></ng-template>
        </tab>

        <!-- 3. conditional, content projected directly -->
        <tab label="if-projected" url="c">
          <p class="body-c">c</p>
        </tab>
      }
    </sa-tabs>
  `,
})
class HostComponent {
  readonly show = signal(true);
}

describe('sa-tabs with a conditional tab', () => {
  it('renders the body of every tab it lists', async () => {
    TestBed.configureTestingModule({ providers: [provideSpaceUiTesting()] });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const labels = [...host.querySelectorAll('button')].map((b) => b.textContent?.trim());

    // A button with an empty panel behind it is the failure this catches. All
    // four facts are asserted as one string so a run reports every arrangement
    // rather than stopping at the first broken one.
    const report = [
      'labels=' + JSON.stringify(labels),
      'plainLazy=' + !!host.querySelector('.body-a'),
      'ifLazy=' + !!host.querySelector('.body-b'),
      'ifProjected=' + !!host.querySelector('.body-c'),
    ].join(' ');

    expect(report).toBe(
      'labels=["plain-lazy","if-lazy","if-projected"] plainLazy=true ifLazy=true ifProjected=true',
    );
  });

  /**
   * The bug this file was actually opened for.
   *
   * The profile page hides a tab the viewer has no permission for. Written as
   * plain fields — `has(...)` called once in a field initializer — every check
   * ran before `PermissionsStore` was filled from storage and never ran again,
   * so the page showed one tab forever. `PermissionsService` reads a signal, so
   * the check has to be inside something that re-evaluates.
   */
  it('reveals a permission-gated tab when the permissions arrive later', async () => {
    TestBed.configureTestingModule({ providers: [provideSpaceUiTesting()] });

    const store = TestBed.inject(PermissionsStore);
    const fixture = TestBed.createComponent(GatedHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const labels = () =>
      [...host.querySelectorAll('button')].map((b) => b.textContent?.trim());

    // Nothing granted yet — exactly the state the page was constructed in.
    expect(labels()).toEqual(['overview']);

    await store.set({ 'erp_employee_documents:view': true });
    fixture.detectChanges();

    expect(labels()).toEqual(['overview', 'documents']);
  });
});

/** The profile page's arrangement, reduced to the part that broke. */
@Component({
  standalone: true,
  imports: [Tabs, Tab, TabContent],
  template: `
    <sa-tabs [render_if_active]="true">
      <tab label="overview" url="overview">
        <ng-template tabContent><p class="body-overview">overview</p></ng-template>
      </tab>

      @if (can().documents) {
        <tab label="documents" url="documents">
          <ng-template tabContent><p class="body-documents">documents</p></ng-template>
        </tab>
      }
    </sa-tabs>
  `,
})
class GatedHostComponent {
  private readonly permissions = inject(PermissionsService);

  readonly can = computed(() => ({
    documents: this.permissions.has('erp_employee_documents:view'),
  }));
}
