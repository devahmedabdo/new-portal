import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, ToastService } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { TaxCodesApi } from '../data-access/accounting.api';
import { TaxCodeRow } from '../data-access/accounting.models';
import { TaxCodeFormModal } from './tax-code-form-modal';
import { TaxSettingsCard } from './tax-settings-card';

/**
 * Taxes (`/taxes`) — API guide section 6.6.
 *
 * The settings that decide whether invoices carry tax at all, above the codes
 * they are billed under. One screen because they are one decision: a laboratory
 * turning tax on reads which codes it has, and the first switch-on creates the
 * two it starts with (VAT14 and EXEMPT) — so a save re-reads the list.
 *
 * Which code a TEST is billed under is chosen on the test or its category;
 * this screen only says what the codes are and which one is the default.
 */
@Component({
  selector: 'app-taxes-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Toolbar, DataTable, Btn, Badge, HasPermDirective, LocalizedPipe, TaxSettingsCard],
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4">
        <app-tax-settings-card (saved)="store.revalidate()" />

        <app-data-table (rowClick)="codeRoute.open($event._id)" data-tax-codes>
          <app-toolbar>
            <sa-btn toolbar-end variant="primary" color="success" icon="plus"
              *appHasPerm="PERM.taxCodesCreate" (clicked)="codeRoute.open('new')">
              {{ t('lis.taxes.add') }}
            </sa-btn>
          </app-toolbar>

          <ng-template #rowTpl let-row>
            <td class="font-mono text-xs text-ink">{{ row.code }}</td>
            <td class="text-ink">{{ row.name | localized }}</td>
            <td class="tabular-nums text-ink">{{ row.kind === 'standard' ? row.rate + '%' : '—' }}</td>
            <td>
              <sa-badge [color]="row.kind === 'standard' ? 'primary' : 'neutral'">
                {{ t('lis.taxes.kind.' + row.kind) }}
              </sa-badge>
            </td>
            <td>
              <sa-badge [color]="row.status === 'inactive' ? 'neutral' : 'success'">
                {{ row.status === 'inactive' ? t('common.inactive') : t('common.active') }}
              </sa-badge>
            </td>
            <td (click)="$event.stopPropagation()">
              <sa-btn *appHasPerm="PERM.taxCodesDelete" icon="delete" color="error"
                [title]="t('common.delete')" (clicked)="remove(row)"></sa-btn>
            </td>
          </ng-template>
        </app-data-table>
      </div>
    </ng-container>
  `,
  providers: [
    ...provideModal(),
    provideDataTable<TaxCodeRow>({
      fetch: (query) => inject(TaxCodesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.taxes.fields.code', fixed: true },
        { key: 'name', labelKey: 'lis.taxes.fields.name' },
        { key: 'rate', labelKey: 'lis.taxes.fields.rate' },
        { key: 'kind', labelKey: 'lis.taxes.fields.kind' },
        { key: 'status', labelKey: 'lis.taxes.fields.isActive' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.taxes.searchPlaceholder' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.taxes.emptyTitle',
          descriptionKey: 'lis.taxes.emptyHint',
          actions: [
            {
              labelKey: 'lis.taxes.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.taxCodesCreate,
              run: () => inject(ModalService).open(TaxCodeFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.taxes.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TaxesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(TaxCodesApi);
  protected readonly store = injectDataTable<TaxCodeRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit: `?code=new` or `?code=<id>`. */
  protected readonly codeRoute = injectModalHost().bind({
    param: 'code',
    open: (value: unknown) => {
      const ref = this.modalService.open(TaxCodeFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /**
   * Soft delete. Refused while a test, a category or the lab default names the
   * code — the dialog stays open on the server's reason, which says to retire
   * it instead. Invoices that used it keep it either way.
   */
  protected remove(row: TaxCodeRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.taxes.deleteTitle',
        messageKey: 'lis.taxes.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.taxes.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
