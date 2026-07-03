import { Component, ElementRef, inject, signal, viewChild, input, contentChildren, } from '@angular/core';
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

  constructor() {
    this.a_route.queryParams.pipe(takeUntilDestroyed()).subscribe(params => {
      const tab_ref = params['tab_url']
      if (tab_ref) {
        const index = this.tabs().findIndex(t => t.url() == tab_ref)
        if (~index) this.active_index.set(index)
      }
    })
  }
  selectTab(index: number, tab: Tab) {
    if (tab.url()) {
      console.log(tab.url)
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