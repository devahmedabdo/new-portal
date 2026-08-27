import { Component, inject, input } from '@angular/core';
import { Icon,   } from '../../../icon/icon';
import { SA_EMPTY_I18N } from '../../../../i18n/tokens/empty';

@Component({
  selector: 'table-empty',
  imports: [Icon],
  templateUrl: './table-empty.html',
})
export class TableEmpty {
  lang = inject(SA_EMPTY_I18N)
  header = input<string>(this.lang.header)
  description = input<string>(this.lang.description)

}
