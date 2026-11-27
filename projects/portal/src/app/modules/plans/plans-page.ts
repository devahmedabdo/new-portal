import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { PlansApi } from './data-access/plans.api';
import { amount, COUNTRY_CODES, countryOf } from '../../core/models/countries';
import { activeOffer, isOffline, PlanRow } from './data-access/plans.models';
import { PlanFormModal } from './plan-form-modal';

/**
 * Packages (`/plans`) — what the platform sells.
 *
 * A plan is global: it belongs to the platform rather than to any laboratory,
 * and a lab can read the public ones but never edit them.
 *
 * Two things about the lifecycle that this screen has to get right:
 *
 *  - **Retiring is `isPublic: false`, not delete.** A retired plan disappears
 *    from the tenant-side upgrade screen while its existing subscribers keep
 *    working, because their entitlements are a copy taken at activation rather
 *    than a live read through the plan. Deleting is offered too, but retiring is
 *    the switch reached for far more often, so it sits on the row.
 *  - **Prices ship as `0`.** The feature allocation was an engineering decision
 *    and is made; pricing is a business one and is not. An unpriced plan is
 *    flagged here so nobody demos the packages screen before they are filled in.
 */
@Component({
  selector: 'app-plans-page',
  templateUrl: './plans-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<PlanRow>({
      fetch: (query) => inject(PlansApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'portal.plans.fields.name', fixed: true },
        { key: 'code', labelKey: 'portal.plans.fields.code' },
        { key: 'features', labelKey: 'portal.plans.fields.features' },
        { key: 'limits', labelKey: 'portal.plans.fields.limits', hideable: true },
        { key: 'price', labelKey: 'portal.plans.fields.price' },
        { key: 'isPublic', labelKey: 'portal.plans.fields.visibility' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.plans.searchPlaceholder' },
      filter: { active: true, columns: ['country', 'hosting', 'isPublic', 'status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.plans.emptyTitle',
          descriptionKey: 'portal.plans.emptyHint',
          actions: [
            {
              labelKey: 'portal.plans.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.plansCreate,
              run: () =>
                inject(ModalService).open(PlanFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'portal.plans.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class PlansPage {
  protected readonly PERM = PERM;

  private readonly api = inject(PlansApi);
  private readonly store = injectDataTable<PlanRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?plan=new` or `?plan=<id>`. */
  protected readonly planRoute = injectModalHost().bind({
    param: 'plan',
    open: (value: unknown) => {
      const ref = this.modalService.open(PlanFormModal, { data: { value } }, 'top');
      // The modal resolves `true` only when a save landed, so a cancelled
      // dialog costs no refetch.
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  protected readonly isOffline = isOffline;
  protected readonly activeOffer = activeOffer;
  protected readonly amount = amount;
  protected readonly countryOf = countryOf;
  protected readonly COUNTRY_CODES = COUNTRY_CODES;

  /** A plan with no price yet cannot be shown to a customer. An offline one is priced once. */
  protected unpriced(row: PlanRow): boolean {
    return isOffline(row) ? !row.oneTimePrice : !row.monthlyPrice && !row.yearlyPrice;
  }

  /** How many quotas the plan caps. `null` is unlimited, so it does not count. */
  protected cappedLimits(row: PlanRow): string[] {
    return Object.entries(row.limits ?? {})
      .filter(([, value]) => typeof value === 'number')
      .map(([key, value]) => `${this.transloco.translate(`portal.plans.limits.${key}`)}: ${value}`);
  }

  /**
   * Publish or retire.
   *
   * Retiring only takes the plan off the tenant-side upgrade screen — every lab
   * already on it keeps working, because a subscription copies its entitlements
   * at activation rather than reading them back through the plan. So it does not
   * ask; it is reversible and harms nobody.
   */
  protected toggleVisibility(row: PlanRow): void {
    const retiring = row.isPublic;
    this.api
      .update(row._id, { isPublic: !retiring })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: retiring ? 'eye-slash' : 'eye',
          message: this.transloco.translate(
            retiring ? 'portal.plans.retired' : 'portal.plans.published',
          ),
          type: retiring ? 'warning' : 'success',
        });
        this.store.revalidate();
      });
  }

  /**
   * Soft delete.
   *
   * Deliberately harder to reach than retiring: a subscriber's `plan` reference
   * would be left pointing at a hidden record, and while their entitlements
   * survive (they are a copy), the plan's name would stop resolving on their
   * subscription screen. Retire instead, unless the plan was never sold.
   */
  protected remove(row: PlanRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.plans.deleteTitle',
        messageKey: 'portal.plans.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.plans.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
