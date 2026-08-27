import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Provider,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import {
  TooltipDirective,
  Icon,
  Popup,
  Btn,
  MenuItem,
  BtnsGroup,
} from '@space-ui/ui';
import { provideToolbarItem } from '../toolbar/toolbar-items-provider';
import { DataTableProvider } from '../data-table-token';
import { FullPagination, Pagination, SimplePagination } from '@space-core-http';

/**
 * Pager + page-size select — a toolbar item contributed by `provideDataTable`.
 * Three shapes, driven by the normalized pagination:
 *  - full   → prev / jump-to-page input / next (with total-page bound)
 *  - simple → prev / next only (no total, no page number — driven by hasPrev/hasMore)
 *  - none   → renders nothing (a plain, unpaginated list)
 * Nothing renders — pager or page-size select — unless there is more than one
 * page to move between.
 */
@Component({
  selector: 'app-pager-item',
  host: { class: 'contents' },
  imports: [
    TranslocoDirective,
    BtnsGroup,
    TooltipDirective,
    Icon,
    Popup,
    MenuItem,
    Btn,
  ],
  template: `
    @if (paged() && pagination(); as p) {
      <ng-container *transloco="let t">
        <sa-btns-group class="inline-block">
          <!-- previous -->
          <sa-btn
            icon="left" variant="edge"
            (clicked)="store.setPage(p.current - 1)"
            [disabled]="full() ? p.current - 1 <= 0 : !simple()!.hasPrev"
          ></sa-btn>

          <!-- jump-to-page (full mode only) -->
          @if (full(); as f) {
            <input
              type="text"
              #page_input
              [value]="f.current"
              (keydown)="onPageInput($event)"
              (blur)="quick_jump()"
              class="focus-visible:outline-none bg-white border-s border-edge appearance-none border-y text-center border-edge duration-300 px-2 font-medium min-w-10"
              [style]="input_width()"
            />
          }

          <!-- next -->
          <sa-btn
            icon="right" variant="edge"
            (clicked)="store.setPage(p.current + 1)"
            [disabled]="full() ? p.current + 1 > total_pages() : !simple()!.hasMore"
          ></sa-btn>

          <!-- limit -->
          <sa-btn variant="edge" icon_in_last="down" (clicked)="limit_popup.open()">
            <sa-popup #limit_popup [height]="300" [width]="200">
              <span popup-trigger>
                {{ p.per }}
              </span>
              @for (limit of limits(); track $index; let l = $last) {
                <menu-item
                  [select]="true"
                  [selected]="limit == p.per"
                  (clicked)="onLimit(limit)"
                >
                  {{ limit }}
                </menu-item>
              }
            </sa-popup>
          </sa-btn>
        </sa-btns-group>
        @if (side_line()) {
          <div class="inline-block h-4.5 bg-panel-active w-0.5"></div>
        }
      </ng-container>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PagerItem {
  protected readonly store = inject(DataTableProvider);

  limits = input<number[]>([10, 25, 50, 75, 100]);
  side_line = input<boolean>(true);

  change_page = output<number>();
  change_limit = output<number>();

  private readonly page_input = viewChild<ElementRef<HTMLInputElement>>('page_input');

  protected readonly pagination = computed<Pagination | null>(() => this.store.pagination());

  protected readonly full = computed<FullPagination | null>(() => {
    const p = this.pagination();
    return p?.mode === 'full' ? p : null;
  });

  protected readonly simple = computed<SimplePagination | null>(() => {
    const p = this.pagination();
    return p?.mode === 'simple' ? p : null;
  });

  /**
   * Whether there is anything to page through.
   *
   * A single-page list gets no pager at all: both arrows would be dead and the
   * page box would read 1 of 1. `hasPrev` counts alongside `hasMore` — hiding
   * the pager on the last page of a long list would strand the reader there
   * with no way back.
   */
  protected readonly paged = computed(() => {
    const full = this.full();
    if (full) return full.total > full.per;

    const simple = this.simple();
    return simple ? simple.hasMore || simple.hasPrev : false;
  });

  protected readonly total_pages = computed(() => {
    const p = this.full();
    return p ? Math.max(1, Math.ceil(p.total / p.per)) : 1;
  });

  protected readonly input_width = computed(() => {
    const page = this.full()?.current;
    const len = page?.toString().length ?? 1;
    return `box-shadow: 0px 1px 1px rgba(0,0,0,0.06); width: calc(${len}ch + 16px);`;
  });

  /** Jump on Enter; also blurs so `quick_jump` doesn't re-fire a second commit. */
  protected onPageInput(event: KeyboardEvent): void {
    if (event.key !== 'Enter') return;
    (event.target as HTMLInputElement).blur();
  }

  /** Commit a typed page on blur, clamped to [1, last page]. */
  protected quick_jump(): void {
    const el = this.page_input()?.nativeElement;
    if (!el) return;

    const raw = Math.floor(Number(el.value));
    const page = Math.min(
      Math.max(1, Number.isFinite(raw) && raw > 0 ? raw : 1),
      this.total_pages(),
    );
    el.value = String(page);

    if (page !== this.full()?.current) this.store.setPage(page);
  }

  protected onLimit(limit: number): void {
    this.change_limit.emit(limit);
    this.store.setLimit(limit);
  }
}

/**
 * Pagination capability: contributes the pager + page-size toolbar item.
 * Always added by `provideDataTable` (the item self-hides when there is no
 * pagination, or only one page of it; the jump-to-page input only appears for
 * `full` pagination).
 */
export function providePager(): Provider[] {
  return [provideToolbarItem(PagerItem, 0)];
}
