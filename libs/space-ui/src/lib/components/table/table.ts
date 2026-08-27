import {
  ElementRef,
  input,
  signal,
  output,
  ViewEncapsulation,
  OnInit,
  inject,
  viewChild,
  Component,
  contentChildren,
  model,
} from "@angular/core";
import { Column } from "./components/column/column";
import { Icon } from "../icon/icon";
import { NgClass, NgTemplateOutlet } from "@angular/common";
import { Selection } from "../selection/selection";
import { Tooltip } from "../tooltip/tooltip";
import { LangPipe } from "../../pipes/lang-pipe";
import { FormsModule } from "@angular/forms";
import { Scroll } from "../scroll/scroll";
import { Loading } from "../loading/loading";

import { ScrollingModule } from "@angular/cdk/scrolling";
import { TablePaginationView } from "./components/table-pagination-view/table-pagination-view";
import { TableEmpty } from "./components/table-empty/table-empty";
import { TABEL_CONFIG, TableConfig } from "./table-config";

@Component({
  selector: 'sa-table',
  imports: [Icon, NgTemplateOutlet, TableEmpty, TablePaginationView, Selection, FormsModule, Tooltip, NgClass, LangPipe, Scroll, Loading, ScrollingModule,],
  templateUrl: './table.html',
  styleUrl: './table.scss',
  encapsulation: ViewEncapsulation.None,
  host: {
    class: 'sa-table-host'
  }
})
export class Table implements OnInit {
  private _cfg = inject(TABEL_CONFIG, { optional: true }) as TableConfig | undefined;

  table_container = viewChild<ElementRef>('table_container_ref') // use in scroll
  header_col_group = viewChild<ElementRef>('header_col_group') //use to calc width
  body_col_group = viewChild<ElementRef>('body_col_group')//use to calc width
  scroll_start = viewChild<Scroll>('scrollStart')
  scroll_end = viewChild<Scroll>('scrollEnd')
  columns = contentChildren(Column)


  sort = model()
  checked = model<any[]>([])
  sort_type = model()

  rows = input<any[]>([])
  loading = input<boolean>(false)
  pagination = input<any>(null)
  printable = input<boolean>(false)
  used = input<any>()
  checkbox = input<boolean>(false)
  check_all = input<boolean>(true)
  classes = input<string>(this._cfg?.classes ?? '')
  row_search_key = input<string>('id')
  show_empty = input<boolean>(true)
  custom_table = input<boolean>(false)
  last_row_classes = input<string>(this._cfg?.last_row_classes ?? '')
  virtual_limit = input<number>(this._cfg?.virtual_limit ?? 25)
  disable_condition = input<(row: any) => boolean>(() => false)
  row_class_condition = input<(row: any) => string>()
  hide_condition = input<(row: any) => boolean>(() => true)

  select_faild = output();
  activate = output<any>()
  head_click = output<Column>()

  all_selected = signal<boolean>(false)
  table_width = signal(0)
  is_rtl = signal(document.documentElement.dir == 'rtl')

  ngOnInit(): void {
    setTimeout(() => {
      this.set_width()
    }, 111)

  }
  set_width() {
    if (this.rows().length < this.virtual_limit()) return
    const body_col_group: any = Array.from(this.body_col_group()!.nativeElement.children[0].children)
    const header_col_group: any = Array.from(this.header_col_group()!.nativeElement.children)
    let full_width = 0
    body_col_group.forEach((col: HTMLElement, index: number) => {
      const max = Math.max(col.clientWidth, header_col_group[index].clientWidth)
      col.style.width = max + 'px'
      header_col_group[index].style.width = max + 'px'
      full_width += max
    });
    this.table_width.set(full_width + 10)
    const is_scrollable = this.table_container()!.nativeElement.scrollWidth > this.table_container()!.nativeElement.clientWidth;
    this.scroll_end()?.isScrollable.set(is_scrollable)
    this.scroll_start()?.isScrollable.set(is_scrollable)
    console.log(this.table_width())
  }

  sort_data(column: Column) {
    if (!column.sort()) return
    const direction = column.sort_type() == 'asc' ? 'desc' : 'asc'
    if (this.sort() === column.key()) {
      column.sort_type.set(direction)
    }
    this.sort.set(column.key())
    this.sort_type.set(direction)
    this.head_click.emit(column)
  }

  row_clicked(col: Column) {
    if (col.no_emit() || this.disable_condition()(col)) return
    this.activate.emit(col)
  }
  selectAllItems(target: EventTarget | null) {
    const checked = (target as HTMLInputElement).checked
    let checked_arr: any[] = [];
    if (checked) {
      this.rows().forEach((ele) => {
        if (!this.disable_condition()(ele)) {
          checked_arr.push(ele);
        }
      });
    } else {
      checked_arr = [];
    }
    this.all_selected.set(checked);
    this.checked.set(checked_arr);
  }

  onSelect(target: EventTarget | null, row: any) {
    const checked = (target as HTMLInputElement).checked
    let checked_arr: any[] = this.checked()
    if (checked) {
      checked_arr.push(row);
    } else {
      let index = checked_arr.findIndex((ele) => ele[this.row_search_key()] == row[this.row_search_key()]);
      checked_arr.splice(index, 1);
    }
    this.checked.set(checked_arr);
    this.all_selected.set(this.checkSelect());
  }
  checkSelect(): boolean {
    return this.rows().every((row) => {
      return this.checked().includes(row);
    })
  }
}