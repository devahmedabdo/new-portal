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
import { TubeChips } from '../../../shared/tube-chips/tube-chips';
import { TemplateTestsApi } from '../data-access/catalogue-templates.api';
import {
  categoryOf,
  SAMPLE_TYPES,
  TemplateTestRow,
} from '../data-access/catalogue-templates.models';
import { TemplateParametersModal } from './template-parameters-modal';
import { TemplateTestFormModal } from './template-test-form-modal';
import { TryEntryModal } from './try-entry/try-entry-modal';

/**
 * Catalogue template — tests (`/catalogue-templates/tests`).
 *
 * The list a laboratory ultimately imports. A lab with the full template loaded
 * has roughly a thousand of these, so this screen leans on the server's paging,
 * search and sort rather than fetching the lot.
 *
 * Parameters live behind their own modal rather than on the test form. They are
 * upserted one at a time by `code` (`PATCH .../parameters`), and `PATCH` on the
 * test itself strips `parameters` outright — deliberately, so a test's parameter
 * list cannot be replaced wholesale by an ordinary edit. Only creation takes
 * them inline.
 */
@Component({
  selector: 'app-template-tests-page',
  templateUrl: './template-tests-page.html',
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
    TubeChips,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<TemplateTestRow>({
      fetch: (query) => inject(TemplateTestsApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'portal.catalogue.tests.fields.name', fixed: true },
        { key: 'code', labelKey: 'portal.catalogue.fields.code' },
        { key: 'category', labelKey: 'portal.catalogue.tests.fields.category' },
        // Where it prints within its category on a lab's report; the list is sorted by it.
        { key: 'order', labelKey: 'portal.catalogue.tests.fields.order', hideable: true },
        { key: 'sampleType', labelKey: 'portal.catalogue.tests.fields.sampleType' },
        { key: 'tubes', labelKey: 'portal.catalogue.tests.fields.tubes', hideable: true },
        { key: 'defaultPrice', labelKey: 'portal.catalogue.tests.fields.defaultPrice' },
        {
          key: 'turnaroundTime',
          labelKey: 'portal.catalogue.tests.fields.turnaroundTime',
          hideable: true,
        },
        { key: 'isActive', labelKey: 'portal.catalogue.fields.isActive' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.catalogue.tests.searchPlaceholder' },
      filter: { active: true, columns: ['sampleType', 'isActive', 'status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.catalogue.tests.emptyTitle',
          descriptionKey: 'portal.catalogue.tests.emptyHint',
          actions: [
            {
              labelKey: 'portal.catalogue.tests.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.catalogueCreate,
              run: () =>
                inject(ModalService).open(
                  TemplateTestFormModal,
                  { data: { value: 'new' } },
                  'top',
                ),
            },
          ],
        },
        filtered: {
          titleKey: 'portal.catalogue.tests.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TemplateTestsPage {
  protected readonly PERM = PERM;
  protected readonly categoryOf = categoryOf;
  protected readonly sampleTypes = SAMPLE_TYPES;

  private readonly api = inject(TemplateTestsApi);
  private readonly store = injectDataTable<TemplateTestRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?test=new` or `?test=<id>`. */
  protected readonly testRoute = injectModalHost().bind({
    param: 'test',
    open: (value: unknown) => {
      const ref = this.modalService.open(TemplateTestFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /** The analytes this test reports, edited one at a time by code. */
  protected openParameters(row: TemplateTestRow): void {
    const ref = this.modalService.open(
      TemplateParametersModal,
      { data: { testId: row._id, testName: row.name, testCode: row.code } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((changed) => {
      if (changed) this.store.revalidate();
    });
  }

  /**
   * The laboratory's result entry form for this analysis, over a sample patient
   * — to try a change to the catalogue as a technician will meet it. Stores nothing.
   */
  protected tryEntry(row: TemplateTestRow): void {
    this.modalService.open(TryEntryModal, { data: { test: row } });
  }

  /**
   * Soft delete.
   *
   * Removes the test from future imports only. A laboratory that already took it
   * keeps its own copy — the import is a copy, not a link, which is the whole
   * design of the template.
   */
  protected remove(row: TemplateTestRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.catalogue.tests.deleteTitle',
        messageKey: 'portal.catalogue.tests.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.catalogue.tests.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
