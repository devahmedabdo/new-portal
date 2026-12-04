import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ViewportService } from '@space/core-bootstrap';
import { PermissionsService } from '@space/core-permissions';
import { Btn, MenuItem, Popup } from '@space/ui';

import { VISITS_TODAY_STATE } from '../../../../modules/visits/list/visits-today';
import { PERM, PermKey } from '../../../permissions/perm-keys';

/** One thing the header lets you start from any page. */
export interface QuickAction {
  key: string;
  labelKey: string;
  icon: string;
  link: string;
  /** The page's own deep link — `?expense=new` opens that page's form. */
  queryParams?: Record<string, string>;
  /** Navigation state the page reads — today's visits, on a list already open on another day. */
  state?: Record<string, unknown>;
  /**
   * EVERY one of these: the route's own gate as well as the right to create,
   * or the button leads a role that may create but not open the list to
   * `/forbidden`.
   */
  perms: readonly PermKey[];
  /** Drawn as the main action — filled, rather than outlined. */
  primary?: boolean;
}

/**
 * What a day at the front desk starts with, in the order it is reached for.
 * Each one is a page's existing deep link, so the header adds no second way
 * of opening a form.
 *
 * Today's visits took the place of a new patient (the owner, 2026-11-29): a
 * patient is registered WITH the visit, on its form, and what the desk comes
 * back to all day is the day's list.
 */
export const QUICK_ACTIONS: readonly QuickAction[] = [
  { key: 'visit', labelKey: 'lis.visits.add', icon: 'plus', link: '/visits/new', perms: [PERM.visitsCreate], primary: true },
  {
    key: 'today',
    labelKey: 'lis.home.visitsToday',
    icon: 'calendar',
    link: '/visits',
    state: { [VISITS_TODAY_STATE]: true },
    perms: [PERM.visitsView],
  },
  {
    key: 'expense',
    labelKey: 'lis.expenses.add',
    icon: 'money-out',
    link: '/expenses',
    queryParams: { expense: 'new' },
    perms: [PERM.expensesView, PERM.expensesCreate],
  },
];

/**
 * The header's quick actions — a new visit, today's visits, an expense — from
 * any page.
 *
 * Buttons on a desktop; below that, one + button that opens them as a menu. The
 * header of a phone holds the menu button, the bell, the user and the lab's
 * logo, and three labelled buttons beside them would push the logo off it.
 * Exactly one of the two is rendered, so there is never a hidden copy to tab
 * into. A role that may start none of them gets neither.
 */
@Component({
  selector: 'app-quick-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Btn, Popup, MenuItem, TranslocoDirective],
  template: `
    <ng-container *transloco="let t">
      @if (actions().length) {
        @if (wide()) {
          <nav class="flex items-center gap-2" [attr.aria-label]="t('lis.home.quickActions')" data-quick-actions="buttons">
            @for (action of actions(); track action.key) {
              <sa-btn [icon]="action.icon" [variant]="action.primary ? 'primary' : 'edge'"
                [color]="action.primary ? 'success' : ''"
                (clicked)="go(action)" [attr.data-quick-action]="action.key">
                {{ t(action.labelKey) }}
              </sa-btn>
            }
          </nav>
        } @else {
          <sa-popup #menu [width]="220" data-quick-actions="menu">
            <sa-btn popup-trigger icon="plus" variant="primary" color="success" classes="!rounded-full"
              [attr.aria-label]="t('lis.home.quickActions')" data-quick-actions-trigger></sa-btn>
            <span class="px-2 pt-1 pb-0.5 text-xs text-ink-secondary">{{ t('lis.home.quickActions') }}</span>
            @for (action of actions(); track action.key) {
              <menu-item [icon]="action.icon" (clicked)="go(action, menu)" [attr.data-quick-action]="action.key">
                {{ t(action.labelKey) }}
              </menu-item>
            }
          </sa-popup>
        }
      }
    </ng-container>
  `,
})
export class QuickActions {
  private readonly permissions = inject(PermissionsService);
  private readonly viewport = inject(ViewportService);
  private readonly router = inject(Router);

  /** Room for the buttons themselves: 1024px and up, beside an open sidebar. */
  protected readonly wide = this.viewport.isDesktop;

  protected readonly actions = computed(() =>
    QUICK_ACTIONS.filter((action) => this.permissions.hasAll(action.perms)),
  );

  /**
   * A navigation rather than a `routerLink`, for one option a link cannot take:
   * `reload` on the same URL. Pressed on a `/visits` that is already the URL —
   * the sidebar's plain link leaves it bare over a list on last week — "Today's
   * visits" was otherwise ignored by the router, and the list stayed where it was.
   */
  protected go(action: QuickAction, menu?: Popup): void {
    menu?.close();
    void this.router.navigate([action.link], {
      queryParams: action.queryParams ?? {},
      state: action.state,
      onSameUrlNavigation: 'reload',
    });
  }
}
