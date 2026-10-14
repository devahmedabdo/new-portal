import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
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
import { RecipesApi } from '../data-access/manufacturing.api';
import {
  canActivateRecipe,
  canArchiveRecipe,
  canVersionRecipe,
  formatPercent,
  formatQuantity,
  isInForce,
  RecipeEnums,
  RecipeRow,
  recipeIsEditable,
  recipeTone,
} from '../data-access/manufacturing.models';
import { RecipeFormModal } from './recipe-form-modal';

/**
 * Recipes (`/manufacturing/recipes`) — how the factory makes its products.
 *
 * ## Version and window are the two columns that matter
 *
 * A recipe is superseded, never edited once in use, so a product has a chain of
 * versions and each one owns a period. The list shows both because "which
 * formula made this batch" is answered by the DATE, not by which row is newest —
 * and a screen that showed only the current one would make that question
 * unanswerable.
 *
 * `isInForce` marks the row that applies today, which is not always the newest:
 * a successor activated for next week is active and not yet in force.
 *
 * ## The actions follow the lifecycle, not the permissions alone
 *
 * A draft edits and activates. An active one archives or spawns a new version —
 * it never edits. An archived one only spawns a version. Offering *Edit* on an
 * active recipe would be offering a save the server refuses.
 */
@Component({
  selector: 'app-recipes-page',
  templateUrl: './recipes-page.html',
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
    provideDataTable<RecipeRow>({
      fetch: (query) => inject(RecipesApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'product', labelKey: 'factory.recipes.fields.product' },
        { key: 'version', labelKey: 'factory.recipes.fields.version' },
        { key: 'window', labelKey: 'factory.recipes.fields.window' },
        { key: 'yield', labelKey: 'factory.recipes.fields.yield' },
        { key: 'lines', labelKey: 'factory.recipes.fields.inputs', hideable: true },
        { key: 'recipeStatus', labelKey: 'factory.recipes.fields.recipeStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.recipes.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['productId', 'recipeStatus', 'productionLineId'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.recipes.emptyTitle',
          descriptionKey: 'factory.recipes.emptyHint',
          actions: [
            {
              labelKey: 'factory.recipes.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.recipesCreate,
              run: () => inject(ModalRouteService).openParam('recipe', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.recipes.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class RecipesPage {
  protected readonly PERM = PERM;
  protected readonly tone = recipeTone;
  protected readonly percent = formatPercent;
  protected readonly quantity = formatQuantity;
  protected readonly isEditable = recipeIsEditable;
  protected readonly canActivate = canActivateRecipe;
  protected readonly canArchive = canArchiveRecipe;
  protected readonly canVersion = canVersionRecipe;
  protected readonly inForce = isInForce;

  private readonly api = inject(RecipesApi);
  private readonly store = injectDataTable<RecipeRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<RecipeEnums>({ statuses: [], lineTypes: [] });

  protected readonly recipeRoute = injectModalHost().bind({
    param: 'recipe',
    open: (value: unknown) => {
      const ref = this.modalService.open(RecipeFormModal, { data: { value } }, 'top');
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

  /**
   * Puts the recipe into service.
   *
   * Activated OPEN-ENDED, which is a succession: the running recipe for that
   * product is closed the day before. The confirmation says so, because a user
   * who does not expect the predecessor to close will read it as data loss.
   *
   * A bounded insertion is deliberately not offered here — it is refused on any
   * overlap, and choosing an end date is a decision that belongs in the form
   * rather than behind a list button.
   */
  protected activate(row: RecipeRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.recipes.activateTitle',
        messageKey: 'factory.recipes.activateMessage',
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
          message: this.transloco.translate('factory.recipes.activated'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /** Takes it out of service. Past orders keep resolving it. */
  protected archive(row: RecipeRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.recipes.archiveTitle',
        messageKey: 'factory.recipes.archiveMessage',
        color: 'warning',
        action: () =>
          this.api
            .archive(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'pause',
          message: this.transloco.translate('factory.recipes.archived'),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  /**
   * Copies it into a new draft version, and opens that.
   *
   * The supported way to change a formula — the running one stays exactly as it
   * was for the batches already made against it.
   */
  protected newVersion(row: RecipeRow): void {
    this.api
      .newVersion(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((draft) => {
        this.toaster.show({
          icon: 'copy',
          message: this.transloco.translate('factory.recipes.versionCreated', {
            version: draft.version,
          }),
          type: 'success',
        });
        this.store.revalidate();
        this.recipeRoute.open(draft._id);
      });
  }

  protected remove(row: RecipeRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.recipes.deleteTitle',
        messageKey: 'factory.recipes.deleteMessage',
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
          message: this.transloco.translate('factory.recipes.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
