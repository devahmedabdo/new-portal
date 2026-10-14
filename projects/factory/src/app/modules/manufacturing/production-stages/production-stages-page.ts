import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Kpi,
  Loading,
  Option,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { ObjectId } from '../../../core/models/erp.models';
import { ProductionStagesApi } from '../data-access/manufacturing.api';
import { ProductionStageRow } from '../data-access/manufacturing.models';
import { ProductionStageFormModal } from './production-stage-form-modal';

/**
 * The process (`/manufacturing/production-stages`) — and it is rendered as a
 * process, not as a table.
 *
 * ## Why this screen is a chain rather than a data table
 *
 * Every other catalogue here is a list of independent rows. A stage is not: the
 * factory reads its process in order, and `sequence` exists precisely so that
 * order is a thing. A sortable grid would let somebody sort by name and see a
 * process that does not exist.
 *
 * So the screen reads `/production-stages/process`, which returns them ordered,
 * and draws them as a sequence with what each one DOES beside it.
 *
 * ## The three flags are the content, not decoration
 *
 * `consumesInput` / `producesOutput` / `producesWaste` are what phase 4 reads to
 * decide which panels a run shows and which movements it posts. A stage named
 * "pulping" tells the software nothing; these tell it everything — so they are
 * badges on every row rather than a hidden column.
 *
 * ## `?lineId=` shows one line's process
 *
 * Including the stages that belong to every line, which is most of them.
 * Filtering to only the pinned ones would render a process with holes.
 */
@Component({
  selector: 'app-production-stages-page',
  templateUrl: './production-stages-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Card,
    Kpi,
    Select,
    Option,
    Btn,
    Badge,
    Alert,
    Loading,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
  ],
  providers: [...provideModal()],
})
export class ProductionStagesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(ProductionStagesApi);
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(false);
  protected readonly stages = signal<ProductionStageRow[]>([]);
  protected readonly error = signal<string | null>(null);

  /** Narrows the process to one line — plus the stages shared by every line. */
  protected readonly lineId = signal<ObjectId | null>(null);

  protected readonly hasStages = computed(() => this.stages().length > 0);

  /**
   * What the process IS, as figures.
   *
   * A chain of twelve steps with three checkpoints and one stage recording
   * nothing is a different process from a chain of twelve that all measure —
   * and that difference is invisible when the only view is the list itself.
   */
  protected readonly checkpointCount = computed(
    () => this.stages().filter((stage) => stage.isQualityCheckpoint).length,
  );

  protected readonly totalMeasurements = computed(() =>
    this.stages().reduce(
      (sum, stage) => sum + (stage.measurements?.length ?? 0),
      0,
    ),
  );

  /**
   * Active stages that declare no readings at all.
   *
   * A stage recording nothing produces a run with no readings on it, which is
   * the quiet way a configurable process stops being one. Retired stages are
   * excluded — one deliberately taken out of use is not a gap.
   */
  protected readonly silentStages = computed(
    () =>
      this.stages().filter(
        (stage) => stage.isActive && !(stage.measurements?.length ?? 0),
      ).length,
  );

  /** Deep-linkable create/edit modal: `?stage=new` or `?stage=<id>`. */
  protected readonly stageRoute = injectModalHost().bind({
    param: 'stage',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        ProductionStageFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.load();
      });
      return ref;
    },
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);

    this.api
      .process(this.lineId() ?? undefined)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.stages.set(rows ?? []);
          this.loading.set(false);
        },
        error: () => {
          this.stages.set([]);
          this.loading.set(false);
          this.error.set('factory.productionStages.loadFailed');
        },
      });
  }

  protected onLineChange(value: string | null): void {
    this.lineId.set(value || null);
    this.load();
  }

  /**
   * How many readings a stage declares.
   *
   * Worth a column: a stage with none records nothing on a run, which is
   * legitimate for a purely transformative step but usually means somebody
   * stopped half way through setting it up.
   */
  protected measurementCount(stage: ProductionStageRow): number {
    return stage.measurements?.length ?? 0;
  }

  /** The required ones, which a run cannot be completed without. */
  protected requiredCount(stage: ProductionStageRow): number {
    return (stage.measurements ?? []).filter((m) => m.required).length;
  }

  /**
   * Refused server-side for a seeded stage, and it should be refused here too
   * once phase 4 exists: a stage with runs behind it cannot be removed without
   * orphaning them. Deactivating is the way to retire a process step.
   */
  protected remove(stage: ProductionStageRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.productionStages.deleteTitle',
        messageKey: 'factory.productionStages.deleteMessage',
        color: 'error',
        action: () =>
          this.api
            .remove(stage._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.productionStages.deleted'),
          type: 'error',
        });
        this.load();
      });
  }

  /** Retiring a step of the process without losing what it recorded. */
  protected toggleActive(stage: ProductionStageRow): void {
    this.api
      .update(stage._id, { isActive: !stage.isActive })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.common.saved'),
          type: 'success',
        });
        this.load();
      });
  }
}
