import { Component, computed, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { BtnsGroup } from "../btns-group/btns-group";
import { Btn } from "../btn/btn";
import { Popup } from "../popup/popup";
import { MenuItem } from "../popup/components/menu-item/menu-item";
import { LangPipe } from '../../pipes/lang-pipe';
import { TooltipDirective } from '../tooltip/directive/tooltip.directive';
import { PAGINATION_CONFIG, PaginationConfig } from './pagination-config';
import { SA_PAGINATION_I18N } from '../../i18n/tokens/pagination';


@Component({
  selector: 'sa-pagination',
  imports: [BtnsGroup, Btn, Popup, MenuItem,    TooltipDirective],
  templateUrl: './pagination.html',
  styleUrl: './pagination.scss',
  providers: [LangPipe]
})
export class Pagination {
  private readonly _cfg = inject(PAGINATION_CONFIG, { optional: true }) as PaginationConfig | undefined;

   lang = inject(SA_PAGINATION_I18N);
  

  page_input = viewChild<ElementRef>('page_input')
  // lang_pipe = inject(LangPipe);

  page_key = input<string>(this._cfg?.page_key || 'page')
  limit_key = input<string>(this._cfg?.limit_key || 'limit')
  total_key = input<string>(this._cfg?.total_key || 'total')
  limits = input<number[]>(this._cfg?.limits || [10, 25, 50, 75, 100])
  pagination = input.required<{ [x: string]: number }>()
  side_line = input<boolean>(this._cfg?.side_line || true)

  input_width = computed(() => {
    const page = this.pagination()?.[this.page_key()];
    const len = page?.toString().length ?? 1;
    return `box-shadow: 0px 1px 1px rgba(0,0,0,0.06); width: calc(${len}ch + 16px);`;
  });
  total_pages = computed(() =>
    this.pagination()
      ? Math.ceil(this.pagination()[this.total_key()] / this.pagination()[this.limit_key()])
      : 0
  );
  pages = computed(() =>
    Array.from({ length: this.total_pages() }, (_, i) => i + 1)
  );
  tooltip = computed(() => { 
    const total = this.pagination()?.[this.total_key()] ?? 0; 
    return `${this.lang.total_text}${total}${this.lang.result_text}`;
  });

  change_page = output<number>()
  change_limit = output<number>()

  on_keydown(event: KeyboardEvent) {
    const allowed = ['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Enter'];

    if (allowed.includes(event.key)) {
      if (event.key === 'Enter') {
        this.quick_jump()
      }
      return;
    }

    if (!/^\d$/.test(event.key)) {
      event.preventDefault();
    }
  }

  quick_jump() {
    const value = this.page_input()?.nativeElement.value;
    console.log('jump', value);
    const page = Number(value);
    if (isNaN(page)) return;
    const clamped = Math.min(Math.max(page, 1), this.total_pages());
    console.log(clamped);
    this.change_page.emit(clamped);
    this.page_input()!.nativeElement.value = clamped.toString();
  }
}
