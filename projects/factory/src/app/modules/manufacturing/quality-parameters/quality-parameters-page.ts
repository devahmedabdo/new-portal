import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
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
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { QualityParametersApi } from '../data-access/manufacturing.api';
import {
  QualityParameterEnums,
  QualityParameterRow,
  toleranceIsComplete,
  toleranceLabel,
  usableValue,
} from '../data-access/manufacturing.models';
import { QualityParameterFormModal } from './quality-parameter-form-modal';

/**
 * Quality parameters (`/manufacturing/quality-parameters`) — what phase 5 tests
 * a reel against.
 *
 * ## These bounds REJECT. A stage measurement's min/max only warn.
 *
 * The distinction is the whole reason this is a separate catalogue rather than
 * more measurements on the drying stage. A drying temperature outside its band
 * is a real reading of a machine misbehaving, and refusing to record it loses
 * the diagnosis. A GSM outside its band is a judgement about the product, and
 * phase 5 fails the lot on it.
 *
 * ## An incomplete tolerance is shown as a defect, not as a blank
 *
 * A parameter with a mode and no bounds is a test that can never fail, and
 * phase 5 would pass every reading against it. A check that always passes is
 * worse than no check, because somebody relies on it — so the row says so in
 * red rather than rendering an empty cell.
 */
@Component({
  selector: 'app-quality-parameters-page',
  templateUrl: './quality-parameters-page.html',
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
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<QualityParameterRow>({
      // Ordered by `sequence` — a test sheet is read top to bottom in the order
      // the lab runs it, not alphabetically. That default lives on the
      // repository (`default_sort`), so nothing is sent from here: a second
      // definition of the same default is one that drifts.
      fetch: (query) => inject(QualityParametersApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'tolerance', labelKey: 'factory.qualityParameters.fields.tolerance' },
        { key: 'toleranceMode', labelKey: 'factory.qualityParameters.fields.mode', hideable: true },
        { key: 'isRequired', labelKey: 'factory.qualityParameters.fields.required' },
        { key: 'precision', labelKey: 'factory.qualityParameters.fields.precision', hideable: true },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.qualityParameters.searchPlaceholder' },
      filter: { active: true, columns: ['toleranceMode', 'isRequired', 'isActive'] },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.qualityParameters.emptyTitle',
          descriptionKey: 'factory.qualityParameters.emptyHint',
          actions: [
            {
              labelKey: 'factory.qualityParameters.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.qualityParametersCreate,
              run: () => inject(ModalRouteService).openParam('parameter', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.qualityParameters.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class QualityParametersPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;
  protected readonly label = toleranceLabel;
  protected readonly isComplete = toleranceIsComplete;

  private readonly api = inject(QualityParametersApi);
  private readonly store = injectDataTable<QualityParameterRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<QualityParameterEnums>({ toleranceModes: [] });

  protected readonly parameterRoute = injectModalHost().bind({
    param: 'parameter',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        QualityParameterFormModal,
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

  protected toggleActive(row: QualityParameterRow): void {
    this.api
      .update(row._id, { isActive: !row.isActive })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.common.saved'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: QualityParameterRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.qualityParameters.deleteTitle',
        messageKey: 'factory.qualityParameters.deleteMessage',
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
          message: this.transloco.translate('factory.qualityParameters.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
