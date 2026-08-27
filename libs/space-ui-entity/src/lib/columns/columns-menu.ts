import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  model,
  signal,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import type { TableColumn } from './columns.provider';
import {
  Btn,
  Icon,
  MenuItem,
  Popup,
  Selection,
  TooltipDirective,
} from '@space-ui/ui';

/**
 * Runtime column visibility for a data table. Only `hideable` columns are
 * listed (all start checked; unchecking hides one) — the rest are always
 * shown and never reachable here. Owns no table state beyond the hidden-keys
 * list (`[(hidden)]`) — the page shares it with the table's `hiddenKeys`
 * input. The last visible column cannot be hidden.
 */
@Component({
  selector: 'app-columns-menu',
  imports: [
    OverlayModule,
    TranslocoDirective,
    Btn,
    Popup,
    MenuItem,
    Selection,
    Icon,
    TooltipDirective,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-popup [auto_close]="false" [title]="t('table.columns')">
        <sa-btn
          popup-trigger
          [saTooltip]="t('table.columns')"
          [attr.aria-label]="t('table.columns')"
          [notify]="hidden().length"
          variant="edge"
          icon="edit-table"
        >
        </sa-btn>
        @for (column of toggleableColumns(); track column.key) {
          <menu-item>
            <sa-selection
              size="xs"
              [checked]="!isHidden(column.key)"
              [disabled]="visibleCount() === 1 && !isHidden(column.key)"
              (change)="toggle(column.key)"
            >
              {{ t(column.labelKey) }}
            </sa-selection>
          </menu-item>
        }
      </sa-popup>
    </ng-container>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ColumnsMenu {
  readonly columns = input.required<readonly TableColumn[]>();
  /** Hidden column keys, two-way — empty by default (all visible). */
  readonly hidden = model<readonly string[]>([]);

  /** Only `hideable` columns are listed for toggling — the rest stay fixed. */
  protected readonly toggleableColumns = computed(() =>
    this.columns().filter((column) => column.hideable),
  );

  protected readonly visibleCount = computed(
    () => this.columns().length - this.hidden().length,
  );

  protected isHidden(key: string): boolean {
    return this.hidden().includes(key);
  }

  protected toggle(key: string): void {
    this.hidden.update((hidden) =>
      hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key],
    );
  }
}
