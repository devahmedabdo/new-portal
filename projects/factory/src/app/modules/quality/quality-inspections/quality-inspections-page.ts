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
import { QualityInspectionsApi } from '../data-access/quality.api';
import {
  canCompleteInspection,
  decisionTone,
  inspectionIsEditable,
  inspectionTone,
  overallResultOf,
  QualityInspectionEnums,
  QualityInspectionRow,
  verdictTone,
} from '../data-access/quality.models';
import { QualityInspectionFormModal } from './quality-inspection-form-modal';

/**
 * The laboratory's log (`/quality/inspections`).
 *
 * ## Two verdict columns, deliberately
 *
 * **Result** is what the readings say; **decision** is what the inspector
 * concluded. They differ every week in this trade — a reel a hair outside its
 * gsm band is released on concession — and a screen showing only one would hide
 * the fact that somebody decided against the numbers, which is exactly what an
 * auditor asks about.
 *
 * The result is computed from each line's **snapshotted** bounds, never from the
 * parameter as it stands now: reading today's limits would re-judge last month's
 * reel.
 *
 * ## A completed inspection offers no Edit
 *
 * It is what the laboratory signed. A re-test is a new inspection, and both stay
 * on the lot.
 */
@Component({
  selector: 'app-quality-inspections-page',
  templateUrl: './quality-inspections-page.html',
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
    provideDataTable<QualityInspectionRow>({
      fetch: (query) => inject(QualityInspectionsApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'lot', labelKey: 'factory.stockLots.title' },
        { key: 'item', labelKey: 'factory.items.title' },
        { key: 'inspectedAt', labelKey: 'factory.qualityInspections.fields.inspectedAt' },
        { key: 'result', labelKey: 'factory.qualityInspections.fields.result' },
        { key: 'decision', labelKey: 'factory.qualityInspections.fields.decision' },
        { key: 'inspectionStatus', labelKey: 'factory.qualityInspections.fields.inspectionStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.qualityInspections.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['inspectionStatus', 'decision', 'itemId'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.qualityInspections.emptyTitle',
          descriptionKey: 'factory.qualityInspections.emptyHint',
          actions: [
            {
              labelKey: 'factory.qualityInspections.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.qualityInspectionsCreate,
              run: () => inject(ModalRouteService).openParam('inspection', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.qualityInspections.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class QualityInspectionsPage {
  protected readonly PERM = PERM;
  protected readonly statusTone = inspectionTone;
  protected readonly decisionTone = decisionTone;
  protected readonly verdictTone = verdictTone;
  protected readonly isEditable = inspectionIsEditable;
  protected readonly canComplete = canCompleteInspection;

  private readonly api = inject(QualityInspectionsApi);
  private readonly store = injectDataTable<QualityInspectionRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<QualityInspectionEnums>({
    statuses: [],
    decisions: [],
  });

  /**
   * Open one record's own page.
   *
   * The list opens a PAGE and the toolbar opens a MODAL: a sheet is OPENED when a reel is pulled for testing, and the readings arrive one instrument at a time over the hour that follows. A dialog
   * holding both jobs asked for answers nobody had yet.
   */
  protected openInspection(row: QualityInspectionRow): void {
    void this.router.navigate(['/quality/inspections', row._id]);
  }

  protected readonly inspectionRoute = injectModalHost().bind({
    param: 'inspection',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        QualityInspectionFormModal,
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

  /**
   * What the READINGS say, computed from each line's snapshotted bounds.
   *
   * The list endpoint returns the stored lines without verdicts — the detail
   * endpoint attaches them — so the column is computed here from the same
   * snapshot the server would use. Reading the parameter instead would re-judge
   * an old reel against today's limits.
   */
  protected result(row: QualityInspectionRow) {
    return row.overallResult ?? overallResultOf(row.lines);
  }

  protected remove(row: QualityInspectionRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.qualityInspections.deleteTitle',
        messageKey: 'factory.qualityInspections.deleteMessage',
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
          message: this.transloco.translate('factory.qualityInspections.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
