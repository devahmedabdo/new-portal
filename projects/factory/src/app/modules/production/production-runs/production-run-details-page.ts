import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormArray,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ConfirmService } from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Column,
  Kpi,
  Loading,
  Option,
  SaControl,
  Select,
  Table,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import { ViewField } from '../../../shared/view-field/view-field';
import { switchMap, tap } from 'rxjs';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import {
  MachinesApi,
  ProductionStagesApi,
} from '../../manufacturing/data-access/manufacturing.api';
import {
  formatQuantity,
  MachineRow,
  MeasurementType,
  StageMeasurement,
} from '../../manufacturing/data-access/manufacturing.models';
import { ProductionRunsApi } from '../data-access/production.api';
import {
  canPostRun,
  canReverseRun,
  isOutOfBand,
  measurementProblems,
  ProductionRunPayload,
  ProductionRunRow,
  runIsEditable,
  runTone,
} from '../data-access/production.models';
import { LiveDocumentBanner, liveDocument } from '../../../shared/live-document/live-document';

interface RunHolder {
  inputs: FormArray<FormGroup> | null;
  outputs: FormArray<FormGroup> | null;
  wastes: FormArray<FormGroup> | null;
  row: ProductionRunRow | null;
  /**
   * The readings, kept here so `submit` can reach them.
   *
   * They live outside the reactive form — their keys are not known until the
   * stage is — and `submit` receives only the form value and the store, so the
   * holder is the seam. The component keeps this in step with its signal.
   */
  measurements: Record<string, unknown>;
}

const RUN_HOLDER = new InjectionToken<RunHolder>('production-run-details-holder');

function inputGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    itemId: fb.control<ObjectId | null>(null, Validators.required),
    lotId: fb.control<ObjectId | null>(null),
    quantity: fb.control<number | null>(null, [
      Validators.required,
      Validators.min(0.000001),
    ]),
    warehouseId: fb.control<ObjectId | null>(null),
    notes: fb.control(''),
  });
}

function outputGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    itemId: fb.control<ObjectId | null>(null, Validators.required),
    quantity: fb.control<number | null>(null, [
      Validators.required,
      Validators.min(0.000001),
    ]),
    warehouseId: fb.control<ObjectId | null>(null),
    lotCode: fb.control(''),
    measuredGsm: fb.control<number | null>(null),
    measuredWidth: fb.control<number | null>(null),
    measuredMoisture: fb.control<number | null>(null),
    notes: fb.control(''),
  });
}

function wasteGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    wasteTypeId: fb.control<ObjectId | null>(null, Validators.required),
    quantity: fb.control<number | null>(null, [
      Validators.required,
      Validators.min(0.000001),
    ]),
    warehouseId: fb.control<ObjectId | null>(null),
    reason: fb.control(''),
  });
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** What the stage says this sheet is. */
interface StageShape {
  _id: ObjectId;
  code: string;
  consumesInput: boolean;
  producesOutput: boolean;
  producesWaste: boolean;
  isQualityCheckpoint: boolean;
  measurements: StageMeasurement[];
}

/**
 * One shift sheet, whole (`/production/production-runs/:id`) — **generated from
 * the stage, not written per stage**.
 *
 * ## Why this is a page and not the modal it replaced
 *
 * A run is STARTED and then filled in. The operator declares the order, the
 * stage and the machine when the shift begins; the consumptions, the reels, the
 * broke and every declared reading accumulate over the hours that follow. A
 * dialog that demanded all of it at once was a dialog nobody could open at the
 * right moment — so opening a run is now two fields
 * ({@link ProductionRunFormModal}) and the sheet lives here.
 *
 * This is also where phase 3 pays for itself: the stage declares what it
 * consumes, produces, wastes and measures, and this page renders exactly that.
 * There is no pulping form and no drying form, and adding a reading to the
 * process is still a row in the stage catalogue rather than a change here.
 *
 * ## The panels come from the flags
 *
 * `consumesInput` / `producesOutput` / `producesWaste` decide which of the three
 * panels exists. Sending one the stage does not declare is refused server-side,
 * so offering it would be offering a save that fails.
 *
 * ## The measurement inputs come from the declaration
 *
 * One control per declared reading, typed by `dataType`. The map is keyed by the
 * stage's own `key`s and sent WHOLE — a PATCH replaces it rather than merging,
 * which is what lets a mis-keyed reading be removed.
 *
 * ## The band warns; it never blocks
 *
 * A reading outside `min`/`max` is coloured and left alone. The server posts it:
 * a drying temperature of 300 is a real reading of a machine misbehaving, and
 * refusing to record it loses the diagnosis. **Do not disable Post on it.** The
 * bounds that reject are quality parameters, and they belong to phase 5.
 *
 * ## A posted run is a RECORD
 *
 * It has moved material out of the store and a reel into it; the server refuses
 * the PATCH. The way back is *Reverse*.
 */
@Component({
  selector: 'app-production-run-details-page',
  templateUrl: './production-run-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LiveDocumentBanner,
    DatePipe,
    ReactiveFormsModule,
    TranslocoDirective,
    LocalizedPipe,
    HasPermDirective,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Card,
    Kpi,
    Badge,
    Btn,
    Alert,
    Loading,
    TooltipDirective,
    Table,
    Column,
    ViewField,
  ],
  providers: [
    {
      provide: RUN_HOLDER,
      useFactory: (): RunHolder => ({
        inputs: null,
        outputs: null,
        wastes: null,
        row: null,
        measurements: {},
      }),
    },
    provideFormStore<ProductionRunRow, ProductionRunRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          code: fb.control(''),
          productionOrderId: fb.control<ObjectId | null>(null, Validators.required),
          productionStageId: fb.control<ObjectId | null>(null, Validators.required),
          machineId: fb.control<ObjectId | null>(null),
          /**
           * WHO ran it.
           *
           * Declared on the payload since this module shipped and rendered on
           * no screen, so every run in the books says nobody made it. A sheet
           * that cannot name its operators is a sheet nobody can be asked about
           * — which is half of what a production record is for.
           */
          operatorIds: fb.control<ObjectId[]>([]),
          startedAt: fb.control(''),
          endedAt: fb.control(''),
          notes: fb.control(''),
          inputs: fb.array([] as FormGroup[]),
          outputs: fb.array([] as FormGroup[]),
          wastes: fb.array([] as FormGroup[]),
        });

        const holder = inject(RUN_HOLDER);
        holder.inputs = group.get('inputs') as FormArray<FormGroup>;
        holder.outputs = group.get('outputs') as FormArray<FormGroup>;
        holder.wastes = group.get('wastes') as FormArray<FormGroup>;
        return group;
      },
      /* `paramMap`, not `snapshot` — the router reuses the component. */
      load: () => {
        const fb = inject(NonNullableFormBuilder);
        const holder = inject(RUN_HOLDER);
        const api = inject(ProductionRunsApi);

        return inject(ActivatedRoute).paramMap.pipe(
          switchMap((params) => api.get(params.get('id') as ObjectId)),
          tap((row) => {
            holder.row = row;
            /*
             * Grown before the patch — `FormArray.patchValue` drops values past
             * the current length, so a sheet with four inputs patched into an
             * empty array would keep none.
             */
            const grow = (
              array: FormArray<FormGroup> | null,
              wanted: number,
              factory: () => FormGroup,
            ) => {
              if (!array) return;
              while (array.length < wanted) array.push(factory());
              while (array.length > wanted) array.removeAt(array.length - 1);
            };
            grow(holder.inputs, row.inputs?.length ?? 0, () => inputGroup(fb));
            grow(holder.outputs, row.outputs?.length ?? 0, () => outputGroup(fb));
            grow(holder.wastes, row.wastes?.length ?? 0, () => wasteGroup(fb));
          }),
        );
      },
      toForm: (row) => ({
        code: row.code,
        productionOrderId: row.productionOrderId,
        productionStageId: row.productionStageId,
        machineId: row.machineId ?? null,
        operatorIds: (row.operatorIds ?? []).map(String),
        startedAt: row.startedAt ? row.startedAt.slice(0, 16) : '',
        endedAt: row.endedAt ? row.endedAt.slice(0, 16) : '',
        notes: row.notes ?? '',
        inputs: (row.inputs ?? []).map((line) => ({
          itemId: line.itemId,
          lotId: line.lotId ?? null,
          quantity: line.quantity,
          warehouseId: line.warehouseId ?? null,
          notes: line.notes ?? '',
        })),
        outputs: (row.outputs ?? []).map((line) => ({
          itemId: line.itemId,
          quantity: line.quantity,
          warehouseId: line.warehouseId ?? null,
          lotCode: line.lotCode ?? '',
          measuredGsm: line.measured?.['gsm'] ?? null,
          measuredWidth: line.measured?.['width'] ?? null,
          measuredMoisture: line.measured?.['moisture'] ?? null,
          notes: line.notes ?? '',
        })),
        wastes: (row.wastes ?? []).map((line) => ({
          wasteTypeId: line.wasteTypeId,
          quantity: line.quantity,
          warehouseId: line.warehouseId ?? null,
          reason: line.reason ?? '',
        })),
      }),
      submit: (value) => {
        const v = value as any;
        const holder = inject(RUN_HOLDER);
        // Sent whole: a PATCH REPLACES the map rather than merging into it,
        // which is what lets a mis-keyed reading be removed.
        const measurements = { ...holder.measurements };

        const body: ProductionRunPayload = {
          productionOrderId: v.productionOrderId,
          productionStageId: v.productionStageId,
          machineId: v.machineId || undefined,
          // Omitted when nobody is named, never sent as `[]`: an empty array is
          // a claim that the run had no operators, which is different from not
          // saying.
          operatorIds: v.operatorIds?.length ? v.operatorIds : undefined,
          startedAt: String(v.startedAt ?? '').trim() || undefined,
          endedAt: String(v.endedAt ?? '').trim() || undefined,
          measurements,
          notes: String(v.notes ?? '').trim() || undefined,
          inputs: (v.inputs ?? [])
            .filter((line: any) => num(line.quantity) !== null)
            .map((line: any) => ({
              itemId: line.itemId,
              lotId: line.lotId || undefined,
              quantity: num(line.quantity)!,
              warehouseId: line.warehouseId || undefined,
              notes: String(line.notes ?? '').trim() || undefined,
            })),
          outputs: (v.outputs ?? [])
            .filter((line: any) => num(line.quantity) !== null)
            .map((line: any) => {
              // Only the readings that were actually taken: a zero here is a
              // claim about the reel, not a blank.
              const measured: Record<string, number> = {};
              if (num(line.measuredGsm) !== null) measured['gsm'] = num(line.measuredGsm)!;
              if (num(line.measuredWidth) !== null) measured['width'] = num(line.measuredWidth)!;
              if (num(line.measuredMoisture) !== null) {
                measured['moisture'] = num(line.measuredMoisture)!;
              }

              return {
                itemId: line.itemId,
                quantity: num(line.quantity)!,
                warehouseId: line.warehouseId || undefined,
                lotCode: String(line.lotCode ?? '').trim() || undefined,
                measured,
                notes: String(line.notes ?? '').trim() || undefined,
              };
            }),
          // Only the type and the quantity: the recovery item belongs to the
          // waste type, and the server copies it from there.
          wastes: (v.wastes ?? [])
            .filter((line: any) => num(line.quantity) !== null)
            .map((line: any) => ({
              wasteTypeId: line.wasteTypeId,
              quantity: num(line.quantity)!,
              warehouseId: line.warehouseId || undefined,
              reason: String(line.reason ?? '').trim() || undefined,
            })),
        };

        const code = String(v.code ?? '').trim().toUpperCase();
        if (code) body.code = code;

        return inject(ProductionRunsApi).update(holder.row!._id, body);
      },
      successToastKey: 'factory.productionRuns.saved',
      embedded: true,
    }),
  ],
})
export class ProductionRunDetailsPage {
  protected readonly PERM = PERM;
  protected readonly quantity = formatQuantity;
  protected readonly tone = runTone;
  protected readonly outOfBand = isOutOfBand;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    ProductionRunRow,
    ProductionRunRow
  >;
  protected readonly form = this.store.form;

  private readonly holder = inject(RUN_HOLDER);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(ProductionRunsApi);
  private readonly machinesApi = inject(MachinesApi);
  private readonly stagesApi = inject(ProductionStagesApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly row = signal<ProductionRunRow | null>(null);

  /**
   * The machines of the order's line, and only those.
   *
   * The server refuses a machine belonging to another line
   * (`RUN_LINE_MISMATCH`), so an unscoped picker offers a choice the save
   * rejects — after the whole sheet has been filled in. Loaded from the row
   * rather than on a `(chosed)`: this page opens on an EXISTING run, and
   * `(chosed)` never fires for a value the form was written.
   */
  protected readonly machines = signal<MachineRow[]>([]);

  private loadedMachinesFor: string | null = null;

  private loadMachines(productionLineId: ObjectId | null): void {
    const key = productionLineId ? String(productionLineId) : '';
    if (key === this.loadedMachinesFor) return;
    this.loadedMachinesFor = key;

    this.machines.set([]);
    if (!productionLineId) return;

    this.machinesApi
      .forLine(productionLineId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => this.machines.set(rows),
        error: () => this.machines.set([]),
      });
  }
  protected readonly busy = signal(false);

  /** The declaration this whole form is rendered from. */
  protected readonly stage = signal<StageShape | null>(null);

  /**
   * The readings, keyed by the stage's own keys.
   *
   * Held outside the reactive form because the keys are not known until the
   * stage is: a `FormGroup` whose controls change shape per selection is more
   * machinery than a map, and the map is exactly what the API takes.
   */
  protected readonly measurements = signal<Record<string, unknown>>({});

  /** A `FormArray` is not a signal, so the panel counts need a tick. */
  private readonly formTick = signal(0);

  protected readonly loading = computed(() => this.store.status() === 'loading');

  protected get inputs(): FormArray<FormGroup> {
    return this.form.get('inputs') as FormArray<FormGroup>;
  }
  protected get outputs(): FormArray<FormGroup> {
    return this.form.get('outputs') as FormArray<FormGroup>;
  }
  protected get wastes(): FormArray<FormGroup> {
    return this.form.get('wastes') as FormArray<FormGroup>;
  }

  /** A posted run has moved stock. The way back is Reverse, not Edit. */
  protected readonly readOnly = computed(() => {
    const row = this.row();
    return !row || !runIsEditable(row);
  });

  protected readonly canPost = computed(() => {
    const row = this.row();
    return !!row && canPostRun(row);
  });

  protected readonly canReverse = computed(() => {
    const row = this.row();
    return !!row && canReverseRun(row);
  });

  /** Everything the server will refuse at POST — so the sheet can say so first. */
  protected readonly problems = computed(() => {
    const declaration = this.stage();
    if (!declaration) return [];
    return measurementProblems(declaration.measurements ?? [], this.measurements());
  });

  /** A sheet recording nothing at all cannot be posted. */
  protected readonly recordsNothing = computed(() => {
    this.formTick();
    return this.inputs.length + this.outputs.length + this.wastes.length === 0;
  });

  /**
   * Keeps this page current while somebody else works on the same document —
   * see `liveDocument`. Unsaved edits are never overwritten; the banner asks.
   */
  protected readonly live = liveDocument({
    type: 'erp_production_runs',
    reload: () => this.store.reload(),
    dirty: () => this.form.dirty,
  });

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.formTick.update((n) => n + 1));

    // The holder is what `submit` can reach; the signal is what the template
    // renders. One writer keeps them from drifting.
    effect(() => {
      this.holder.measurements = this.measurements();
    });

    effect(() => {
      if (this.store.status() !== 'loaded') return;

      const row = this.holder.row;
      if (!row || row === this.row()) return;

      this.row.set(row);
      this.measurements.set({ ...(row.measurements ?? {}) });
      if (!runIsEditable(row)) this.form.disable({ emitEvent: false });
      else this.form.enable({ emitEvent: false });
      this.loadStage(String(row.productionStageId));
      this.loadMachines(row.productionOrder?.productionLineId ?? null);
      this.formTick.update((n) => n + 1);
    });
  }

  /**
   * Reads the stage that shapes the sheet.
   *
   * Called when a run loads and whenever the operator picks a different stage:
   * the panels and the readings both come from here, so a stale declaration
   * would render the wrong form entirely.
   */
  protected loadStage(stageId: string | null): void {
    if (!stageId) {
      this.stage.set(null);
      return;
    }

    this.stagesApi
      .get(stageId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((row) => {
        this.stage.set({
          _id: row._id,
          code: row.code,
          consumesInput: row.consumesInput,
          producesOutput: row.producesOutput,
          producesWaste: row.producesWaste,
          isQualityCheckpoint: row.isQualityCheckpoint,
          measurements: row.measurements ?? [],
        });
        this.pruneToDeclaration();
      });
  }

  /**
   * Drops readings the newly-chosen stage does not declare.
   *
   * Switching stages on a draft otherwise leaves the previous stage's keys in
   * the map, and posting refuses an undeclared key — the run would become
   * unpostable for a reason nothing on screen explains.
   */
  private pruneToDeclaration(): void {
    const declared = new Set((this.stage()?.measurements ?? []).map((m) => m.key));
    const kept: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(this.measurements())) {
      if (declared.has(key)) kept[key] = value;
    }
    this.measurements.set(kept);
  }

  protected measurementValue(key: string): unknown {
    return this.measurements()[key];
  }

  protected setMeasurement(key: string, value: unknown): void {
    this.measurements.update((current) => ({ ...current, [key]: value }));
  }

  /** From an `<input>`, which hands back a string for every type. */
  protected onMeasurementInput(key: string, event: Event, type: MeasurementType): void {
    const target = event.target as HTMLInputElement;
    const raw = type === 'boolean' ? target.checked : target.value;
    this.setMeasurement(key, raw);
  }

  protected problemFor(key: string): string | null {
    const found = this.problems().find((problem) => problem.key === key);
    return found ? found.problem : null;
  }

  protected addInput(): void {
    if (!this.readOnly()) this.inputs.push(inputGroup(this.fb));
  }
  protected removeInput(index: number): void {
    if (!this.readOnly()) this.inputs.removeAt(index);
  }
  protected addOutput(): void {
    if (!this.readOnly()) this.outputs.push(outputGroup(this.fb));
  }
  protected removeOutput(index: number): void {
    if (!this.readOnly()) this.outputs.removeAt(index);
  }
  protected addWaste(): void {
    if (!this.readOnly()) this.wastes.push(wasteGroup(this.fb));
  }
  protected removeWaste(index: number): void {
    if (!this.readOnly()) this.wastes.removeAt(index);
  }

  // ── lifecycle actions ─────────────────────────────────────────────────────

  /**
   * Commits the sheet: material leaves the store, the reels enter it.
   *
   * Everything is re-validated server-side here, so this is where the
   * interesting refusals surface — an undeclared reading, a lot with nothing
   * left, a stage that does not declare the panel a line was keyed into.
   */
  protected post(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    void this.confirm
      .ask({
        titleKey: 'factory.productionRuns.postTitle',
        messageKey: 'factory.productionRuns.postMessage',
        color: 'success',
        action: () => this.api.post(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          type: 'success',
          message: this.transloco.translate('factory.productionRuns.posted'),
        });
        // Reload: posting creates the movements and the lots, and the whole
        // sheet switches to the record view.
        this.store.reload();
      });
  }

  /** Undoes a posted run with equal and opposite movements. */
  protected reverse(): void {
    const row = this.row();
    if (!row || this.busy()) return;

    void this.confirm
      .ask({
        titleKey: 'factory.productionRuns.reverseTitle',
        messageKey: 'factory.productionRuns.reverseMessage',
        color: 'warning',
        action: () => this.api.reverse(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'undo',
          type: 'warning',
          message: this.transloco.translate('factory.productionRuns.reversed'),
        });
        this.store.reload();
      });
  }

  /** The order this sheet belongs to. */
  protected openOrder(): void {
    const id = this.row()?.productionOrderId;
    if (!id) return;
    void this.router.navigate(['/production/production-orders', id]);
  }

  protected remove(): void {
    const row = this.row();
    if (!row) return;

    void this.confirm
      .ask({
        titleKey: 'factory.productionRuns.deleteTitle',
        messageKey: 'factory.productionRuns.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          type: 'error',
          message: this.transloco.translate('factory.productionRuns.deleted'),
        });
        void this.router.navigate(['/production/production-runs']);
      });
  }
}
