import { Component, inject, input } from '@angular/core';
import { TABEL_PAGINATION_CONFIG, TabelPaginationConfig } from './tabel-pagination-config';
import { SA_PAGINATION_I18N } from '../../../../i18n/tokens/pagination';

@Component({
  selector: 'sa-tabel-pagination-view',
  imports: [ ],
  templateUrl: './tabel-pagination-view.html', 
})
export class TabelPaginationView {
  private readonly _cfg = inject(TABEL_PAGINATION_CONFIG, { optional: true }) as TabelPaginationConfig | undefined;
  lang= inject(SA_PAGINATION_I18N)
  pagination = input<any>(null)
  page_key = input<string>(this._cfg?.page_key || 'current')
  limit_key = input<string>(this._cfg?.limit_key || 'per')
  total_key = input<string>(this._cfg?.total_key || 'total')

}
