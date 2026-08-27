import { Directive, TemplateRef, inject, input } from '@angular/core';

import { FilterSegment } from './filter-control'; 

/**
 * Declares ONE filter field for FilterMenu. Wrap a `[filterColumn]` field in an
 * `<ng-template filterField="col">` — the directive captures the field as a
 * TemplateRef plus its metadata; FilterMenu decides WHERE and WHETHER to render
 * it (inline in expanded mode, in the funnel panel, or as a toggle in the
 * overflow dropdown). Same idiom as DataTable's `#rowTpl` + `ngTemplateOutlet`.
 *
 * Because the field lives in a TemplateRef it is NOT instantiated until the menu
 * outlets it — so an inactive overflow filter (e.g. a SelectBox with a backend
 * `[source]`) creates nothing and makes ZERO API calls until activated.
 *
 *   <app-filter-menu [expanded]="true" [limit]="5">
 *     <ng-template filterField="branch" [label]="t('reports.fields.branch')" [primary]="true">
 *       <app-select-box filterColumn="branch" [source]="branchSrc" [fetchById]="branchFetch" />
 *     </ng-template>
 *     <ng-template filterField="supplier" [label]="t('reports.fields.supplier')">
 *       <app-select-box filterColumn="supplier" [source]="supplierSrc" />
 *     </ng-template>
 *   </app-filter-menu>
 */
@Directive({ selector: 'ng-template[filterField]' })
export class FilterField {
  /** The field's column key — mirrors the inner `[filterColumn]`. */
  readonly column = input.required<string>({ alias: 'filterField' });
  /**
   * Which backend filter segment the field writes to (drives where the store
   * routes its value). Default `'column'`; a date range uses `'range-date'`,
   * a time-of-day range `'range-time'`, etc.
   */
  readonly segment = input<FilterSegment>('column');
  /** Already-translated field label (the page template runs under `*transloco`). */
  readonly label = input<string>('');
  /** Always shown inline (up to the menu's `expand`). Default false → overflow. */
  readonly primary = input<boolean>(false);
  /** Always shown AND gates Apply: the button is disabled until this has a value. */
  readonly required = input<boolean>(false);
  /** Optional leading icon shown with the field (inline) and in the overflow list. */
  readonly icon = input<string | undefined>(undefined);

  readonly tpl = inject<TemplateRef<unknown>>(TemplateRef);
}
