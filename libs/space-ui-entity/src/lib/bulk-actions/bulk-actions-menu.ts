import { Btn, Icon, MenuItem, Popup, TooltipDirective } from '@space-ui/ui';
import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  signal,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import type { BulkAction } from './bulk-actions.provider';

export type { BulkAction };

/**
 * Selection actions trigger (per Figma): a toolbar button carrying the
 * selected-count badge, opening a menu of page-declared actions. Knows
 * nothing about rows or APIs — the page combines the picked action with
 * its table selection.
 */
@Component({
  selector: 'app-bulk-actions',
  imports: [
    OverlayModule,
    TranslocoDirective,
    Btn,
    Popup,
    MenuItem,
    Icon,
    TooltipDirective,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-popup [title]="t('common.actions') + ' ' + count()">
        <!-- [notify]="count()"   -->
        <sa-btn
          popup-trigger
          [saTooltip]="t('common.actions')"
          [attr.aria-label]="t('common.actions')"
          [disabled]="count() === 0"
          [notify]="count()"
         variant="edge"
          icon="sliders-horizontal"
        ></sa-btn>

        @for (item of actions(); track item.id) {
          <menu-item
            [class]="item.danger ? 'text-error-500 dark:text-error-400' : ''"
            (clicked)="pick(item)"
            [divider]="$last"
            [icon]="item.icon"
          >
            {{ t(item.labelKey) }}
          </menu-item>
        }
        <menu-item (clicked)="clearSelection()" icon="x">
          {{ t('table.clearSelection') }}
        </menu-item>
      </sa-popup>
    </ng-container>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BulkActionsMenu {
  readonly actions = input.required<readonly BulkAction[]>();
  /** Selected-rows count — badge + disabled state. */
  readonly count = input.required<number>();

  readonly action = output<BulkAction>();
  /** Built-in "unselect all" picked — the page resets its selection. */
  readonly clear = output<void>();

  protected pick(action: BulkAction): void {
    this.action.emit(action);
  }

  protected clearSelection(): void {
    this.clear.emit();
  }
}
