import {
  Component,
  computed,
  contentChild,
  signal,
  TemplateRef,
  input,
} from "@angular/core";

@Component({
  selector: 'sa-column',
  imports: [],
  template: `<ng-template #column><ng-content></ng-content></ng-template> `,
  styleUrl: './column.scss'
})
export class Column {

  content = contentChild<TemplateRef<any>>(TemplateRef);
  th = contentChild<TemplateRef<any>>('th');
  
  
  
  no_emit = input<boolean>(false);
  only_print = input<boolean>(false);
  only_view = input<boolean>(false);
  sticky = input<boolean>(false);
  key = input<string>();
  subkey = input<string>();
  head = input<string>();
  tooltip = input<string>();
  max_width = input<number>();
  min_width = input<number>();
  td_classes = input<string>('');

  sort = input<boolean>(false);
  sort_type = signal('desc')

  classes = computed(() => {
    let classes = ''
    if (this.only_view()) classes += 'print:hidden'
    if (this.only_print()) classes += ' print:table-cell'
    if (this.sticky()) classes += ' top-0 sticky start-0 z-10 duration-300 bg-white'
    return classes
  })
  styles = computed(() => {
    let styles = ''
    if (this.max_width()) styles += `max-width:${this.max_width()}`
    if (this.min_width()) styles += `min-width:${this.min_width()}`
    return styles

  })
}