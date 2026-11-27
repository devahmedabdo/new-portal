import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Icon, MenuItem, Popup } from '@space/ui';

import { BranchRef, CurrentBranchService } from '../../../branch/current-branch.service';

/**
 * The header's branch: which branch this device works in, and — where there is
 * more than one to choose from — the place to choose it, once. A new visit,
 * expense or supplier bill starts on it.
 *
 * Shown only when there is a choice to make or to see: a laboratory of one
 * branch has nothing to say here.
 */
@Component({
  selector: 'app-branch-chip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Popup, MenuItem, Icon, LocalizedPipe],
  template: `
    @if (branch.choosable()) {
      <sa-popup *transloco="let t" #menu [width]="240" header_class="block" data-branch-chip>
        <button popup-trigger type="button"
          class="flex max-w-44 cursor-pointer items-center gap-1.5 rounded-full border border-edge px-3 py-1.5 text-sm text-ink hover:bg-panel-secondary"
          [attr.aria-label]="t('lis.branch.thisDevice')">
          <sa-icon icon="store" [size]="16" class="shrink-0 text-ink-secondary"></sa-icon>
          @if (branch.current(); as current) {
            <span class="truncate" data-branch-current>{{ (current.name | localized) || current.code }}</span>
          } @else {
            <span class="truncate text-warning-600" data-branch-none>{{ t('lis.branch.choose') }}</span>
          }
          <sa-icon icon="down" [size]="14" class="shrink-0 text-ink-secondary"></sa-icon>
        </button>

        <div class="border-b border-edge px-3 py-2">
          <span class="block text-sm font-medium">{{ t('lis.branch.thisDevice') }}</span>
          <span class="block text-xs text-ink-secondary">{{ t('lis.branch.hint') }}</span>
        </div>
        @for (option of branch.usable() ?? []; track option._id) {
          <menu-item icon="store" (clicked)="pick(option, menu)" [attr.data-branch-option]="option._id">
            {{ (option.name | localized) || option.code }}
            @if (option._id === branch.id()) {
              <sa-icon end-badge icon="check-mark" [size]="16" class="text-success-500"></sa-icon>
            }
          </menu-item>
        }
      </sa-popup>
    }
  `,
})
export class BranchChip {
  protected readonly branch = inject(CurrentBranchService);

  protected pick(option: BranchRef, menu: { close(): void }): void {
    this.branch.choose(option);
    menu.close();
  }
}
