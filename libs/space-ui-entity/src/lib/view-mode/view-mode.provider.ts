import {
  ChangeDetectionStrategy,
  Component,
  InjectionToken,
  Provider,
  WritableSignal,
  inject,
  signal,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Icon, TooltipDirective } from '@space-ui/ui';

import { provideToolbarItem } from '../toolbar/toolbar-items-provider';

export type ViewMode = 'table' | 'cards';

/**
 * The shared state contributed by `provideViewMode()`. The DataTable
 * injects this (optional) to read the active mode; the toolbar item
 * writes to it. The page never needs to wire anything manually.
 */
export interface ViewModeHost {
  readonly mode: WritableSignal<ViewMode>;
}

export const ViewModeProvider = new InjectionToken<ViewModeHost>(
  'ViewModeProvider',
);

/**
 * The capability's toolbar control: a table/cards segmented button,
 * self-served from the ViewModeProvider token.
 * Contributed via provideToolbarItem — the Toolbar renders it without
 * knowing this capability exists.
 */
@Component({
  selector: 'app-view-mode-item',
  host: { class: 'contents' },
  imports: [TranslocoDirective, Icon, TooltipDirective],
  template: `
    <ng-container *transloco="let t">
      <div
        class="inline-flex items-center rounded-lg border border-edge bg-panel-secondary overflow-hidden"
        role="group"
        [attr.aria-label]="t('table.viewMode')"
      >
        <button
          type="button"
          class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors"
          [class.bg-brand]="host.mode() === 'table'"
          [class.text-on-brand]="host.mode() === 'table'"
          [class.text-ink-secondary]="host.mode() !== 'table'"
          (click)="host.mode.set('table')"
          [attr.aria-pressed]="host.mode() === 'table'"
          [saTooltip]="t('table.viewTable')"
        >
          <sa-icon icon="table" [size]="15" />
        </button>
        <button
          type="button"
          class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors"
          [class.bg-brand]="host.mode() === 'cards'"
          [class.text-on-brand]="host.mode() === 'cards'"
          [class.text-ink-secondary]="host.mode() !== 'cards'"
          (click)="host.mode.set('cards')"
          [attr.aria-pressed]="host.mode() === 'cards'"
          [saTooltip]="t('table.viewCards')"
        >
          <sa-icon icon="grid" [size]="15" />
        </button>
      </div>
    </ng-container>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ViewModeItem {
  protected readonly host = inject(ViewModeProvider);
}

/**
 * Declare the table/cards view-mode toggle in `providers`:
 *
 *   providers: [
 *     provideDataTable({ … }),
 *     provideViewMode(),       // adds toggle button to toolbar automatically
 *   ]
 *
 * The DataTable sources its active mode from the ViewModeProvider token
 * (no `[viewMode]` binding needed). A `#cardTpl` content child must still
 * be provided to the `<app-data-table>` element for the cards layout.
 *
 * @param defaultMode  Starting mode (default `'table'`).
 * @param order        Toolbar sort order (default 15 — after most items).
 */
export function provideViewMode(
  defaultMode: ViewMode = 'table',
  order = 15,
): Provider[] {
  return [
    {
      provide: ViewModeProvider,
      useFactory: (): ViewModeHost => ({ mode: signal<ViewMode>(defaultMode) }),
    },
    provideToolbarItem(ViewModeItem, order),
  ];
}
