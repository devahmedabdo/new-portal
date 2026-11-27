import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  CdkDrag,
  CdkDragDrop,
  CdkDragHandle,
  CdkDropList,
  moveItemInArray,
} from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { forkJoin } from 'rxjs';
import {
  isLinked,
  moveItem,
  parameterFromTest,
  quickParameterBlocker,
  QuickParameterBlocker,
} from '@lab-shared/catalogue';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, ModalService, ModalShell } from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Icon,
  Loading,
  Option,
  Select,
  Selection,
  ToastService,
  TooltipDirective,
} from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/admin.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { TemplateTestsApi } from '../data-access/catalogue-templates.api';
import {
  TemplateLinkFlag,
  TemplateMasterParameterRow,
  TemplateTestParameterRow,
  TestSection,
} from '../data-access/catalogue-templates.models';
import { TemplateMasterParameterFormModal } from '../parameters/template-master-parameter-form-modal';
import { TryEntryModal } from './try-entry/try-entry-modal';

export interface ParametersModalData {
  testId: ObjectId;
  testName: string;
  testCode: string;
}

/**
 * Which master parameters one template analysis measures.
 *
 * ## It links; it does not define
 *
 * Parameters are defined once, on the Parameters page: unit, entry rules,
 * formula, intervals. This modal only says which of them the test measures, in
 * what order, under which of the test's sections, whether each is required, and
 * whether it prints.
 *
 * Three ways to add one — the same three a laboratory has on its own tests
 * (both follow `@lab-shared/catalogue`):
 *
 *  - **Link** an existing master from the picker.
 *  - **New parameter** — define it, and it is linked when its form closes.
 *  - **Create from this test** — a master named after the test, taking its code.
 *    The server links the master that already has that code, untouched, or
 *    creates it; it never duplicates or overwrites one.
 *
 * ## The order
 *
 * The order is the order the analytes print in, and it is DRAGGED: the list is a
 * CDK drop list, each row a drag locked to the vertical. Dragging is a mouse
 * gesture, so the handle is a button that also takes the arrow keys — otherwise
 * the order would be unreachable from a keyboard. Either way one save goes out
 * for the whole new order, and the server's answer settles it.
 *
 * The sections themselves are edited on the test form; here a column is placed
 * under one. Every change saves as it happens, and the list behind refreshes on
 * close.
 */
@Component({
  selector: 'app-template-parameters-modal',
  templateUrl: './template-parameters-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    CdkDropList,
    CdkDrag,
    CdkDragHandle,
    Select,
    Option,
    Selection,
    Btn,
    Badge,
    Icon,
    Alert,
    Loading,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
  ],
})
export class TemplateParametersModal {
  protected readonly PERM = PERM;
  protected readonly data = inject<ParametersModalData>(DIALOG_DATA);

  private readonly api = inject(TemplateTestsApi);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Dragging is disabled outright for a reader, rather than left to fail on the
   * save: a row that slides back a moment later reads as a bug.
   */
  protected readonly canReorder = inject(PermissionsService).has(PERM.catalogueUpdate);

  protected readonly columns = signal<TemplateTestParameterRow[]>([]);
  /** The test's section headings, in print order. */
  protected readonly sections = signal<TestSection[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly busy = signal(false);
  protected readonly attachError = signal<string | null>(null);

  /** The master picked in the "link" picker, before it is linked. */
  protected readonly pick = new FormControl<ObjectId | null>(null);

  /** What the test still needs before a master can be made from it. */
  protected readonly quickBlocker: QuickParameterBlocker | null = quickParameterBlocker({
    code: this.data.testCode,
    name: this.data.testName,
  });

  /** Set once anything is written, so the list behind refreshes on close. */
  private touched = false;

  constructor() {
    this.load();
  }

  /** The laboratory's entry form with these columns, over a sample patient — stacked on this one. */
  protected tryEntry(): void {
    this.modals.open(TryEntryModal, {
      data: { test: { _id: this.data.testId, name: this.data.testName, code: this.data.testCode } },
    });
  }

  protected close(): void {
    this.dialogRef.close(this.touched);
  }

  protected load(): void {
    this.loading.set(true);
    this.loadFailed.set(false);
    // The test too, for the section headings its columns can be placed under.
    forkJoin({
      columns: this.api.parameters(this.data.testId),
      test: this.api.get(this.data.testId),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ columns, test }) => {
          this.sections.set(test?.sections ?? []);
          this.setColumns(columns);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }

  private setColumns(columns: TemplateTestParameterRow[] | null | undefined): void {
    // `order` is how the analytes print on a report, so that is the order shown.
    this.columns.set([...(columns ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)));
  }

  /** The shared duplicate rule: by id, or by code. */
  private alreadyLinked(candidate: { id?: ObjectId | null; code?: string | null }): boolean {
    return isLinked(this.columns(), candidate, (column) => ({
      id: column.parameter,
      code: column.code,
    }));
  }

  // ----- link / unlink --------------------------------------------------------

  protected attach(): void {
    const id = this.pick.value;
    if (!id) return;
    this.linkMaster(id, null);
    this.pick.setValue(null);
  }

  private linkMaster(id: ObjectId, code: string | null): void {
    this.attachError.set(null);
    if (this.alreadyLinked({ id, code })) {
      this.attachError.set('portal.catalogue.parameters.alreadyAttached');
      return;
    }

    this.busy.set(true);
    this.api
      .attachParameter(this.data.testId, { parameter: id, order: this.columns().length })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (columns) => {
          this.busy.set(false);
          this.touched = true;
          this.setColumns(columns);
        },
        error: () => this.busy.set(false),
      });
  }

  /**
   * A master named after the test, taking its code — the shared rule. Sent by
   * code: the server links an existing master with that code untouched, or
   * creates it.
   */
  protected quickCreate(): void {
    const payload = parameterFromTest({ code: this.data.testCode, name: this.data.testName });
    if (!payload) return;

    this.attachError.set(null);
    if (this.alreadyLinked({ code: payload.code })) {
      this.attachError.set('portal.catalogue.parameters.alreadyAttached');
      return;
    }

    this.busy.set(true);
    this.api
      .setParameter(this.data.testId, { ...payload, order: this.columns().length })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.touched = true;
          this.load();
        },
        error: () => this.busy.set(false),
      });
  }

  /** Off this analysis only. The master stays — another analysis may link it. */
  protected detach(column: TemplateTestParameterRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.catalogue.parameters.detachTitle',
        messageKey: 'portal.catalogue.parameters.detachMessage',
        color: 'error',
        action: () => this.api.removeParameter(this.data.testId, column.parameter),
      })
      .then((ok) => {
        if (!ok) return;
        this.touched = true;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.catalogue.parameters.detached'),
          type: 'error',
        });
        this.load();
      });
  }

  // ----- the link's own facts -------------------------------------------------

  /**
   * One switch, saved the moment it changes. `required` and `visible` go with
   * every call because the API REPLACES them; the other three are sent only
   * when they are the one changing, and the server keeps them otherwise — as
   * it keeps the section.
   */
  protected setFlag(column: TemplateTestParameterRow, field: TemplateLinkFlag, value: boolean): void {
    this.api
      .attachParameter(this.data.testId, {
        parameter: column.parameter,
        order: column.order,
        required: field === 'required' ? value : column.required,
        visible: field === 'visible' ? value : column.visible,
        ...(field === 'showInEntry' || field === 'printPrevious' || field === 'showTrend' ? { [field]: value } : {}),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((columns) => {
        this.touched = true;
        this.setColumns(columns);
      });
  }

  /**
   * The section a column prints under, saved the moment it changes. A picker
   * re-announcing the value it already shows is not a change and sends nothing;
   * a refusal reloads, so the picker never shows what the server did not keep.
   */
  protected setSection(column: TemplateTestParameterRow, section: string | null): void {
    if ((section || null) === (column.section || null)) return;
    this.api
      .attachParameter(this.data.testId, {
        parameter: column.parameter,
        order: column.order,
        required: column.required,
        visible: column.visible,
        section: section || null,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (columns) => {
          this.touched = true;
          this.setColumns(columns);
        },
        error: () => this.load(),
      });
  }

  // ----- order ----------------------------------------------------------------

  /** Dropped somewhere new. A drop onto its own place is not a change. */
  protected drop(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    const columns = [...this.columns()];
    moveItemInArray(columns, event.previousIndex, event.currentIndex);
    this.saveOrder(columns);
  }

  /**
   * The arrow keys on a focused handle — the keyboard's way to do what a drag
   * does. The rows track by id, so the moved row keeps its element and its
   * focus: pressing again carries on moving the same one.
   */
  protected moveByKey(index: number, delta: -1 | 1, event: Event): void {
    // Or the modal itself scrolls under the press.
    event.preventDefault();
    this.move(index, delta);
  }

  /** The shared move rule. */
  protected move(index: number, delta: -1 | 1): void {
    const columns = moveItem(this.columns(), index, delta);
    if (!columns) return;
    this.saveOrder(columns);
  }

  /** Shown at once, then saved whole; what the server answers settles the order. */
  private saveOrder(columns: TemplateTestParameterRow[]): void {
    this.columns.set(columns);

    this.api
      .reorderParameters(
        this.data.testId,
        columns.map((column) => column._id),
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        this.touched = true;
        this.setColumns(saved);
      });
  }

  // ----- the master behind a column -------------------------------------------

  /** Opens the MASTER. Its form lists every analysis the edit will reach. */
  protected editMaster(column: TemplateTestParameterRow): void {
    const ref = this.modals.open(
      TemplateMasterParameterFormModal,
      { data: { value: column.parameter } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      if (!saved) return;
      this.touched = true;
      this.load();
    });
  }

  /** Define a parameter the catalogue lacks; it is linked as soon as it saves. */
  protected newMaster(): void {
    const ref = this.modals.open(TemplateMasterParameterFormModal, { data: { value: 'new' } }, 'top');
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      const row = saved as TemplateMasterParameterRow | undefined;
      if (row?._id) this.linkMaster(row._id, row.code);
    });
  }
}
