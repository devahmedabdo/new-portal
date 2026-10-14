import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, provideModal } from '@space/ui-modal';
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
import { TemplateLetterheadsApi } from '../data-access/letterheads.api';
import { TemplateLetterheadRow } from '../data-access/letterheads.models';

/**
 * Catalogue template — letterheads (`/catalogue/letterheads`).
 *
 * The ready headers and footers every laboratory can import from its
 * dashboard, and that a report design points at. Each row opens the designer
 * (`/catalogue/letterheads/:id`).
 *
 * A delete is refused while a report design still points at the letterhead —
 * the design would print an empty header — so the confirmation's failure is
 * shown rather than swallowed.
 */
@Component({
  selector: 'app-template-letterheads-page',
  templateUrl: './template-letterheads-page.html',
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
    provideDataTable<TemplateLetterheadRow>({
      fetch: (query) => inject(TemplateLetterheadsApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'portal.catalogue.fields.name', fixed: true },
        { key: 'code', labelKey: 'portal.catalogue.fields.code' },
        {
          key: 'description',
          labelKey: 'portal.catalogue.letterheads.fields.description',
          hideable: true,
        },
        { key: 'isActive', labelKey: 'portal.catalogue.fields.isActive' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.catalogue.letterheads.searchPlaceholder' },
      filter: { active: true, columns: ['isActive', 'status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.catalogue.letterheads.emptyTitle',
          descriptionKey: 'portal.catalogue.letterheads.emptyHint',
          actions: [
            {
              labelKey: 'portal.catalogue.letterheads.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.catalogueCreate,
              run: () => void inject(Router).navigate(['/catalogue/letterheads', 'new']),
            },
          ],
        },
        filtered: {
          titleKey: 'portal.catalogue.letterheads.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TemplateLetterheadsPage {
  protected readonly PERM = PERM;

  private readonly api = inject(TemplateLetterheadsApi);
  private readonly store = injectDataTable<TemplateLetterheadRow>();
  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  protected open(id: string): void {
    void this.router.navigate(['/catalogue/letterheads', id]);
  }

  /**
   * Opens the designer over this letterhead's data, as a NEW one — which is
   * how a library of variants is built: one header, then the same header with
   * a thinner band or without the QR.
   */
  protected copy(row: TemplateLetterheadRow): void {
    void this.router.navigate(['/catalogue/letterheads', 'new'], {
      queryParams: { copyOf: row._id },
    });
  }

  /** Soft delete. Labs that already imported it keep their own copy. */
  protected remove(row: TemplateLetterheadRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.catalogue.letterheads.deleteTitle',
        messageKey: 'portal.catalogue.letterheads.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.catalogue.letterheads.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
