import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { forkJoin } from 'rxjs';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar, refreshOnClose } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { TestGroupsApi } from '../data-access/test-catalog.api';
import { TestGroupRow } from '../data-access/test-catalog.models';
import { GroupFormModal } from './group-form-modal';

/**
 * Test groups (`/test-groups`) — the laboratory's own bundles: "Fever profile",
 * "Pre-employment".
 *
 * A group is a saved SELECTION, nothing more. Reception picks one on a visit and
 * its tests land in the basket, each priced from the price list as if picked one
 * by one — no group reaches the visit or the invoice, which is why there is
 * nothing here about money.
 */
@Component({
  selector: 'app-groups-page',
  templateUrl: './groups-page.html',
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
    HasPermDirective,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<TestGroupRow>({
      fetch: (query) => inject(TestGroupsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.groups.fields.code', fixed: true },
        { key: 'name', labelKey: 'lis.groups.fields.name' },
        { key: 'tests', labelKey: 'lis.groups.fields.tests' },
        // Where it sits among the groups reception sees; the list is sorted by it.
        { key: 'order', labelKey: 'lis.groups.fields.order', hideable: true },
        { key: 'status', labelKey: 'common.status' },
      ],

      limiter: true,
      search: { placeholder: 'lis.groups.searchPlaceholder' },
      filter: { active: true, columns: ['status'] },

      bulkActions: {
        actions: [
          {
            id: 'delete',
            labelKey: 'common.delete',
            icon: 'delete',
            danger: true,
            perm: PERM.testGroupsDelete,
          },
        ],
        trackBy: (row) => row._id,
        onAction: (_action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = inject(TestGroupsApi);
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<TestGroupRow>();

          void confirm
            .ask({
              titleKey: 'lis.groups.deleteTitle',
              messageKey: 'lis.groups.deleteMessage',
              color: 'error',
              // No bulk endpoint for the catalogue — one DELETE per row, joined
              // so the dialog can wait on the lot and report a failed one.
              action: () => forkJoin(rows.map((row) => api.remove(row._id))),
            })
            .then((ok) => {
              if (!ok) return;
              host.selection.set([]);
              toaster.show({
                icon: 'delete',
                message: transloco.translate('lis.groups.deleted'),
                type: 'error',
                header: transloco.translate('common.deleted'),
              });
              store.revalidate();
            });
        },
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.groups.emptyTitle',
          descriptionKey: 'lis.groups.emptyHint',
          actions: [
            {
              labelKey: 'lis.groups.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.testGroupsCreate,
              run: () =>
                inject(ModalService).open(GroupFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.groups.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class GroupsPage {
  protected readonly PERM = PERM;

  /** The first few test codes, so a row says what is in the group without opening it. */
  protected firstCodes(row: TestGroupRow): string {
    const codes = (row.tests ?? []).map((test) => test.code).filter(Boolean);
    return codes.slice(0, 4).join(' · ') + (codes.length > 4 ? ' …' : '');
  }

  private readonly modalService = inject(ModalService);

  protected readonly groupRoute = injectModalHost().bind({
    param: 'group',
    open: (value: unknown) => refreshOnClose(this.modalService.open(GroupFormModal, { data: { value } }, 'top')),
  });
}
