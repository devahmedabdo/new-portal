import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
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

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { PartnersApi } from '../data-access/purchasing.api';
import { PartnerRow } from '../data-access/purchasing.models';
import { PartnerFormModal } from './partner-form-modal';

/**
 * Partners (`/purchasing/partners`) — suppliers, customers, and the many that
 * are both.
 *
 * ## One screen, not two
 *
 * The two roles are independent flags on one record, so this is a single list
 * with a role filter rather than a suppliers page and a customers page. That
 * matters beyond tidiness: "which of our partners are also customers" is a real
 * question in this trade — a carton plant buys board and sells its trim back —
 * and two separate lists cannot answer it.
 *
 * Both flags are shown as badges per row for the same reason.
 *
 * ## Deletion is guarded by history, and the button knows it
 *
 * A partner with any order or receipt is refused (`partnerInUse`), because those
 * documents name it. Retiring is `isActive: false`, which keeps the history
 * readable and takes it out of the pickers — so the row action offers *retire*
 * as the ordinary path and delete only as the exception.
 */
@Component({
  selector: 'app-partners-page',
  templateUrl: './partners-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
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
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<PartnerRow>({
      fetch: (query) => inject(PartnersApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'roles', labelKey: 'factory.partners.fields.roles' },
        { key: 'taxNumber', labelKey: 'factory.partners.fields.taxNumber', hideable: true },
        { key: 'phone', labelKey: 'factory.partners.fields.phone', hideable: true },
        { key: 'city', labelKey: 'factory.partners.fields.city', hideable: true },
        { key: 'paymentTermDays', labelKey: 'factory.partners.fields.paymentTerm', hideable: true },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.partners.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['isSupplier', 'isCustomer', 'isActive', 'city'],
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.partners.emptyTitle',
          descriptionKey: 'factory.partners.emptyHint',
          actions: [
            {
              labelKey: 'factory.partners.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.partnersCreate,
              run: () => inject(ModalRouteService).openParam('partner', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.partners.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class PartnersPage {
  protected readonly PERM = PERM;

  private readonly api = inject(PartnersApi);
  private readonly store = injectDataTable<PartnerRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?partner=new` or `?partner=<id>`. */
  protected readonly partnerRoute = injectModalHost().bind({
    param: 'partner',
    open: (value: unknown) => {
      const ref = this.modalService.open(PartnerFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /**
   * Retires or reinstates a partner.
   *
   * The ordinary path once a partner has been traded with: it leaves every order
   * and receipt readable while taking the partner out of the pickers. Deleting is
   * refused in that case anyway.
   */
  protected toggleActive(row: PartnerRow): void {
    this.api
      .update(row._id, { isActive: !row.isActive })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate(
            row.isActive
              ? 'factory.partners.retired'
              : 'factory.partners.reinstated',
          ),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /** Refused server-side once the partner has orders or receipts. */
  protected remove(row: PartnerRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.partners.deleteTitle',
        messageKey: 'factory.partners.deleteMessage',
        color: 'error',
        action: () =>
          this.api
            .remove(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.partners.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
