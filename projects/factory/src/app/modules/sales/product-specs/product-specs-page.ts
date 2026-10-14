import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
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
import { ProductSpecsApi } from '../data-access/sales.api';
import {
  canActivateSpec,
  canVersionSpec,
  ProductSpecEnums,
  ProductSpecRow,
  specIsEditable,
  specTone,
} from '../data-access/sales.models';
import { ProductSpecFormModal } from './product-spec-form-modal';

/**
 * Customer specifications (`/sales/product-specs`) — what each customer has
 * agreed to accept.
 *
 * ## The version and its window are COLUMNS
 *
 * "Which specification did we accept this reel against" is answered by the
 * dates, never by the newest row — which is the entire reason the entity is
 * versioned. A list that showed only the current one would make the question
 * unanswerable from this screen.
 *
 * ## An archived version is not a dead row
 *
 * It still answers for everything shipped inside its window. It is greyed, not
 * hidden, and `GET /product-specs/active?on=` reads it happily.
 *
 * ## Activate is `approve`, not `update`
 *
 * Drafting what the factory *might* accept and committing it to what the factory
 * *will be held to* are two acts, and routinely two people.
 */
@Component({
  selector: 'app-product-specs-page',
  templateUrl: './product-specs-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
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
    LocalizedPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ProductSpecRow>({
      fetch: (query) => inject(ProductSpecsApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'partner', labelKey: 'factory.productSpecs.fields.customer' },
        { key: 'item', labelKey: 'factory.productSpecs.fields.item' },
        { key: 'version', labelKey: 'factory.productSpecs.fields.version' },
        { key: 'window', labelKey: 'factory.productSpecs.fields.window' },
        { key: 'lines', labelKey: 'factory.productSpecs.fields.lines' },
        { key: 'widths', labelKey: 'factory.productSpecs.fields.widths', hideable: true },
        { key: 'specStatus', labelKey: 'factory.productSpecs.fields.specStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.productSpecs.searchPlaceholder' },
      filter: { active: true, columns: ['specStatus', 'partnerId', 'itemId'] },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.productSpecs.emptyTitle',
          descriptionKey: 'factory.productSpecs.emptyHint',
          actions: [
            {
              labelKey: 'factory.productSpecs.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.productSpecsCreate,
              run: () => inject(ModalRouteService).openParam('spec', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.productSpecs.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ProductSpecsPage {
  protected readonly PERM = PERM;
  protected readonly tone = specTone;
  protected readonly isEditable = specIsEditable;
  protected readonly canActivate = canActivateSpec;
  protected readonly canVersion = canVersionSpec;

  private readonly api = inject(ProductSpecsApi);
  private readonly store = injectDataTable<ProductSpecRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<ProductSpecEnums>({
    statuses: [],
    toleranceModes: [],
  });

  /**
   * The CREATE dialog: `?spec=new`.
   *
   * Create only. Editing a specification means reading it first — the version,
   * the window, which tolerances are still unfilled — and that is the details
   * page the row opens.
   */
  protected readonly specRoute = injectModalHost().bind({
    param: 'spec',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        ProductSpecFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));
  }

  /** The row opens the document, not a dialog. */
  protected openRow(row: ProductSpecRow): void {
    void this.router.navigate(['/sales/product-specs', row._id]);
  }

  /** How many tolerances the customer agreed, and how many of them bite. */
  protected criticalCount(row: ProductSpecRow): number {
    return (row.lines ?? []).filter((line) => line.isCritical).length;
  }

  /** `1000 · 1200` — the widths this customer takes at all. */
  protected widthsLabel(row: ProductSpecRow): string {
    return (row.widths ?? []).length ? row.widths.join(' · ') : '—';
  }

  /**
   * Copies it into a new draft, and opens it.
   *
   * The supported way to change a specification in force: the running version
   * stays exactly as it was for everything already shipped against it.
   */
  protected newVersion(row: ProductSpecRow): void {
    this.api
      .newVersion(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((created) => {
        this.toaster.show({
          icon: 'copy',
          message: this.transloco.translate('factory.productSpecs.versioned'),
          type: 'success',
        });
        // Straight into the new draft: nobody makes a version to look at it,
        // and the tolerances it was made to change are on the page.
        void this.router.navigate(['/sales/product-specs', created._id]);
      });
  }

  /**
   * Puts it into force, open-ended.
   *
   * A **succession**: the running version is closed the day before and archived.
   * A bounded window is an insertion and is refused on overlap, so it belongs on
   * the form where the dates can be typed, not on a one-click row action.
   */
  protected activate(row: ProductSpecRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.productSpecs.activateTitle',
        messageKey: 'factory.productSpecs.activateMessage',
        color: 'success',
        action: () =>
          this.api
            .activate(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.productSpecs.activated'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: ProductSpecRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.productSpecs.deleteTitle',
        messageKey: 'factory.productSpecs.deleteMessage',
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
          message: this.transloco.translate('factory.productSpecs.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
