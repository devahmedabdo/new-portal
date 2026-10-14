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

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { TemplateCategoriesApi } from '../data-access/catalogue-templates.api';
import { TemplateCategoryRow } from '../data-access/catalogue-templates.models';
import { TemplateCategoryFormModal } from './template-category-form-modal';

/**
 * Catalogue template — disciplines (`/catalogue-templates/categories`).
 *
 * These are the groupings a laboratory picks from when it imports: a lab chooses
 * "Haematology", not 18 individual tests, so this list is the unit the import
 * screen actually works in.
 *
 * Editing here does not reach a laboratory that already imported the category —
 * the import is a copy, and a lab owns what it took. Fixing a name in the
 * template fixes it for future imports only.
 */
@Component({
  selector: 'app-template-categories-page',
  templateUrl: './template-categories-page.html',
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
    provideDataTable<TemplateCategoryRow>({
      fetch: (query) => inject(TemplateCategoriesApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'portal.catalogue.categories.fields.name', fixed: true },
        { key: 'code', labelKey: 'portal.catalogue.fields.code' },
        // Where it prints on a lab's report; the list is sorted by it.
        { key: 'order', labelKey: 'portal.catalogue.categories.fields.order', hideable: true },
        { key: 'isActive', labelKey: 'portal.catalogue.fields.isActive' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.catalogue.categories.searchPlaceholder' },
      filter: { active: true, columns: ['isActive', 'status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.catalogue.categories.emptyTitle',
          descriptionKey: 'portal.catalogue.categories.emptyHint',
          actions: [
            {
              labelKey: 'portal.catalogue.categories.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.catalogueCreate,
              run: () =>
                inject(ModalService).open(
                  TemplateCategoryFormModal,
                  { data: { value: 'new' } },
                  'top',
                ),
            },
          ],
        },
        filtered: {
          titleKey: 'portal.catalogue.categories.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TemplateCategoriesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(TemplateCategoriesApi);
  private readonly store = injectDataTable<TemplateCategoryRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?category=new` or `?category=<id>`. */
  protected readonly categoryRoute = injectModalHost().bind({
    param: 'category',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        TemplateCategoryFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /**
   * Soft delete.
   *
   * The server refuses a category that still has template tests pointing at it —
   * they would lose what they group under. Labs that already imported it are
   * unaffected either way: their copy is theirs.
   */
  protected remove(row: TemplateCategoryRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.catalogue.categories.deleteTitle',
        messageKey: 'portal.catalogue.categories.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.catalogue.categories.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
