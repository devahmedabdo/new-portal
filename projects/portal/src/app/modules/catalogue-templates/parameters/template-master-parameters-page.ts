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
import { TemplateParametersApi } from '../data-access/catalogue-templates.api';
import {
  INPUT_TYPES,
  TemplateMasterParameterRow,
  VALUE_TYPES,
} from '../data-access/catalogue-templates.models';
import { TemplateMasterParameterFormModal } from './template-master-parameter-form-modal';

/**
 * Catalogue template — master parameters (`/catalogue/parameters`).
 *
 * Every measurable thing the platform ships, defined ONCE: Haemoglobin's unit,
 * how it is entered, its pick-list, its formula and its reference intervals.
 * Template analyses link their columns to these, and a laboratory's import
 * copies them into that lab's own parameter catalogue.
 *
 * The "needs review" badge is the catalogue migration's work queue: rows it
 * could not decide about on its own, and deliberately did not guess at.
 */
@Component({
  selector: 'app-template-master-parameters-page',
  templateUrl: './template-master-parameters-page.html',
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
  ],
  providers: [
    ...provideModal(),
    provideDataTable<TemplateMasterParameterRow>({
      fetch: (query) => inject(TemplateParametersApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'portal.catalogue.parameters.fields.name', fixed: true },
        { key: 'code', labelKey: 'portal.catalogue.fields.code' },
        // What a report prints instead of the name — worth seeing beside the
        // code, because the two are read as one thing and are not.
        { key: 'reportKey', labelKey: 'portal.catalogue.parameters.fields.reportKey', hideable: true },
        { key: 'unit', labelKey: 'portal.catalogue.parameters.fields.unit' },
        { key: 'inputType', labelKey: 'portal.catalogue.parameters.fields.inputType', hideable: true },
        { key: 'references', labelKey: 'portal.catalogue.parameters.fields.references', hideable: true },
        { key: 'isActive', labelKey: 'portal.catalogue.fields.isActive' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.catalogue.parameters.searchPlaceholder' },
      // Each of these is in the repository's `allowed_filter_fields`; one that
      // is not would be dropped server-side and return every row unfiltered.
      filter: { active: true, columns: ['valueType', 'inputType', 'needsReview', 'isActive'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.catalogue.parameters.emptyTitle',
          descriptionKey: 'portal.catalogue.parameters.emptyHint',
          actions: [
            {
              labelKey: 'portal.catalogue.parameters.newParameter',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.catalogueCreate,
              run: () =>
                inject(ModalService).open(
                  TemplateMasterParameterFormModal,
                  { data: { value: 'new' } },
                  'top',
                ),
            },
          ],
        },
        filtered: {
          titleKey: 'portal.catalogue.parameters.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TemplateMasterParametersPage {
  protected readonly PERM = PERM;
  protected readonly valueTypes = VALUE_TYPES;
  protected readonly inputTypes = INPUT_TYPES;

  private readonly api = inject(TemplateParametersApi);
  private readonly store = injectDataTable<TemplateMasterParameterRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?parameter=new` or `?parameter=<id>`. */
  protected readonly parameterRoute = injectModalHost().bind({
    param: 'parameter',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        TemplateMasterParameterFormModal,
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
   * Deletes a master outright.
   *
   * The server refuses (400) while any template analysis links it — the answer
   * to "which ones" is the usage panel in the form. A laboratory that already
   * imported it keeps its own copy either way: the import is a copy.
   */
  protected remove(row: TemplateMasterParameterRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.catalogue.parameters.deleteTitle',
        messageKey: 'portal.catalogue.parameters.deleteMasterMessage',
        color: 'error',
        // Refused (400) while an analysis links it; the dialog stays open with the reason.
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.catalogue.parameters.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
