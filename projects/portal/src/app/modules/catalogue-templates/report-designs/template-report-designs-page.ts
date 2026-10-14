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
import { TemplateReportDesignsApi } from '../data-access/report-designs.api';
import { TemplateReportDesignRow } from '../data-access/report-designs.models';

/**
 * Catalogue template — report designs (`/catalogue/report-designs`).
 *
 * The ready report looks every laboratory can import from its dashboard's
 * library. Each row opens the designer (`/catalogue/report-designs/:id`).
 *
 * An import is a copy: editing or deleting a design here never reaches a lab
 * that already took it. `isActive: false` takes a design out of every lab's
 * library without deleting it.
 */
@Component({
  selector: 'app-template-report-designs-page',
  templateUrl: './template-report-designs-page.html',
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
    provideDataTable<TemplateReportDesignRow>({
      fetch: (query) => inject(TemplateReportDesignsApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'portal.catalogue.fields.name', fixed: true },
        { key: 'code', labelKey: 'portal.catalogue.fields.code' },
        { key: 'description', labelKey: 'portal.catalogue.reportDesigns.fields.description', hideable: true },
        { key: 'isActive', labelKey: 'portal.catalogue.fields.isActive' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.catalogue.reportDesigns.searchPlaceholder' },
      filter: { active: true, columns: ['isActive', 'status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.catalogue.reportDesigns.emptyTitle',
          descriptionKey: 'portal.catalogue.reportDesigns.emptyHint',
          actions: [
            {
              labelKey: 'portal.catalogue.reportDesigns.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.catalogueCreate,
              run: () => void inject(Router).navigate(['/catalogue/report-designs', 'new']),
            },
          ],
        },
        filtered: {
          titleKey: 'portal.catalogue.reportDesigns.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TemplateReportDesignsPage {
  protected readonly PERM = PERM;

  private readonly api = inject(TemplateReportDesignsApi);
  private readonly store = injectDataTable<TemplateReportDesignRow>();
  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  protected open(id: string): void {
    void this.router.navigate(['/catalogue/report-designs', id]);
  }

  /**
   * Opens the designer over this design's data, as a NEW one.
   *
   * A copy rather than a server-side duplicate: nothing is written until the
   * operator saves, and the page opens with every field — including the
   * letterhead — in front of them, already renamed and re-coded.
   */
  protected copy(row: TemplateReportDesignRow): void {
    void this.router.navigate(['/catalogue/report-designs', 'new'], {
      queryParams: { copyOf: row._id },
    });
  }

  /** Soft delete. Labs that already imported the design keep their template. */
  protected remove(row: TemplateReportDesignRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.catalogue.reportDesigns.deleteTitle',
        messageKey: 'portal.catalogue.reportDesigns.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.catalogue.reportDesigns.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
