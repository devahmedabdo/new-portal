import {
  ChangeDetectionStrategy,
  Component,
  Provider,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { TranslocoDirective } from '@jsverse/transloco';

import { Icon, Btn } from '@space-ui/ui';
import { provideToolbarItem } from '../toolbar/toolbar-items-provider';
import { DataTableProvider } from '../data-table-token';
import { NgClass } from '@angular/common';

/**
 * Expandable search box — a toolbar item contributed by `provideDataTable`.
 * Debounced into `store.setSearch()`. Sits in slot 'end' (always last).
 */
@Component({
  selector: 'app-search-item',
  host: { class: 'contents' },
  imports: [TranslocoDirective, Icon, NgClass, Btn],
  template: `
    <ng-container *transloco="let t">
      <div class="relative h-9">
        <!-- <span
          class="pointer-events-none absolute inset-y-0 start-0 flex w-9 items-center justify-center text-ink-secondary">
          <sa-icon icon="search" [size]="15" />
        </span> -->

        <input
          class="focus:w-60 bg-white  border border-edge w-0 rounded-lg duration-300 ps-9 focus:ps-11 focus:outline-0 outline-0 focus:pe-9 h-9 py-2"
          #searchKeyInput
          type="text" (input)="onSearch($event)"
          [ngClass]="{ 'ps-11! w-60! pe-9': expanded() }"
          (blur)="onBlur($event)"  (focus)="searchOpen.set(true)"  [value]="current()"
          [placeholder]="expanded() ? t(placeholderKey) : ''"
        />
        <sa-icon
          (click)="searchKeyInput.focus()"
          icon="search"
          [size]="20"
          class="z-10 absolute cursor-pointer text-ink-secondary top-0 flex items-center justify-center duration-300 h-full inset-s-0 w-9"
        ></sa-icon>
        <sa-icon
          (click)="store.setSearch('')"
          icon="x"
          [size]="20"
          [ngClass]="{ 'opacity-0': !expanded() ||  !current()}"
          class="absolute cursor-pointer top-0 flex items-center justify-center hover:text-(--error-500) duration-300 h-full inset-e-0  w-9"
        ></sa-icon>
        <!-- <form class="relative "  >
  </form> -->

        <!-- <sa-btn class="pointer-events-none absolute inset-y-0 start-0" icon="search"></sa-btn>
        <input type="search" [value]="current()"
          [placeholder]="expanded() ? t(placeholderKey) : ''"
          [attr.aria-label]="t('common.search')"
          class="h-9 rounded-lg border border-edge text-sm text-ink outline-none transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] focus:border-brand"
          [class]="
            expanded()
              ? 'w-56 bg-input-background pe-3 ps-9'
              : 'w-9 cursor-pointer bg-panel hover:bg-panel-hover'
          " (focus)="searchOpen.set(true)" (input)="onSearch($event)" (blur)="onBlur($event)" /> -->
      </div>
    </ng-container>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SearchItem {
  protected readonly store = inject(DataTableProvider);

  protected readonly searchOpen = signal(false);
  /** Restored term (e.g. from the URL) — keeps the input visible. */
  protected readonly current = computed(
    () => this.store.currentQuery().search ?? '',
  );
  protected readonly expanded = computed(
    () => this.searchOpen() || !!this.current(),
  );
  protected readonly placeholderKey =
    this.store.searchPlaceholder ?? 'common.search';

  private readonly terms = new Subject<string>();

  constructor() {
    this.terms
      .pipe(debounceTime(350), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((term) => this.store.setSearch(term));
  }

  protected onSearch(event: Event): void {
    this.terms.next((event.target as HTMLInputElement).value);
  }

  /** Collapse back to the icon when leaving an empty search box. */
  protected onBlur(event: Event): void {
    if (!(event.target as HTMLInputElement).value.trim())
      this.searchOpen.set(false);
  }
}

/**
 * Search capability: contributes the search-box toolbar item (slot 'end', so
 * it sits last). The search options (placeholder) are consumed by the store.
 */
export function provideSearch(): Provider[] {
  return [provideToolbarItem(SearchItem, 0, 'end')];
}
