import { Component, ElementRef, effect, inject, signal, viewChild, input, contentChildren, } from '@angular/core';
import { Tab } from './tab/tab';
import { NgTemplateOutlet } from '@angular/common';
import { Scroll } from '../scroll/scroll'; 
import { Router, ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

@Component({
  selector: 'sa-tabs',
  imports: [NgTemplateOutlet, Scroll],
  templateUrl: './tabs.html',
  styleUrl: './tabs.scss',
})
export class Tabs {
  a_route = inject(ActivatedRoute)
  router = inject(Router)

  render_if_active = input<boolean>(false)

  tabs = contentChildren(Tab);
  tabs_container = viewChild<ElementRef>('tabs_container_ref')
  active_index = signal(0);
  is_rtl = signal(document.documentElement.dir == 'rtl');

  /**
   * The tab named in `?tab_url=`, which usually arrives before the tabs do.
   */
  private readonly requested_url = signal<string | null>(null);

  constructor() {
    this.a_route.queryParams.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.requested_url.set(params['tab_url'] ?? null);
    });

    /*
     * Matched in an effect rather than inside the subscription above.
     *
     * `queryParams` emits synchronously at subscribe time — which is during
     * construction, when `tabs()` is still empty because content queries have
     * not resolved yet. Matching there finds nothing and a deep-linked tab
     * silently opens the first one instead. The effect re-runs once the
     * content children arrive.
     */
    effect(() => {
      const url = this.requested_url();
      const tabs = this.tabs();
      if (!url || !tabs.length) return;

      const index = tabs.findIndex((t) => t.url() === url);
      if (index >= 0) this.active_index.set(index);
    });
  }

  selectTab(index: number, tab: Tab) {
    if (tab.url()) {
      this.router.navigate([], {
        queryParams: {
          tab_url: tab.url(),
        },
        queryParamsHandling: 'merge',
      });
    }
    this.active_index.set(index);
  }
}
