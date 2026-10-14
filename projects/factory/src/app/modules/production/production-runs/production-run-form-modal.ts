import { DIALOG_DATA } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { LocalizedPipe } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { MachinesApi } from '../../manufacturing/data-access/manufacturing.api';
import { MachineRow } from '../../manufacturing/data-access/manufacturing.models';
import { ProductionRunsApi } from '../data-access/production.api';
import { ProductionRunPayload, ProductionRunRow } from '../data-access/production.models';

interface RunModalData {
  value: string;
  /** Pre-selects the order when the board sends somebody here to record a run. */
  orderId?: string;
}

/** Local `yyyy-MM-dd'T'HH:mm:ss` — the shape `sa-datepicker` both emits and reads. */
function nowLocal(): string {
  const date = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

/**
 * Start a shift sheet — the order, the stage, and the machine.
 *
 * ## Why this is three fields when the sheet has a hundred
 *
 * A run is STARTED and then filled in. The operator declares what they are about
 * to do when the shift begins; the consumptions, the reels, the broke and every
 * reading the stage declares accumulate over the hours that follow. The old
 * dialog demanded all of it at once, which made it a dialog nobody could open at
 * the right moment — so the sheet was written up afterwards from a paper note,
 * which is the practice an ERP is bought to end.
 *
 * `createProductionRunSchema` agrees: only `productionOrderId` and
 * `productionStageId` are required. Everything else is optional, and every
 * optional part is a thing that happens later.
 *
 * ## The stage is not one field among many
 *
 * It decides which panels the sheet has and which readings it asks for —
 * `consumesInput` / `producesOutput` / `producesWaste` and the declared
 * measurements. That is the whole of {@link ProductionRunDetailsPage}, which is
 * where it is rendered.
 *
 * ## `startedAt` is a DATETIME, and the format says so
 *
 * `[show_time]` only adds the clock to the popup — the value is emitted THROUGH
 * `format`, so without an explicit datetime format the picker discards the time
 * and a 06:00 start and an 18:00 one become the same shift.
 *
 * ## Create only
 *
 * There is no `load`. The sheet is filled in, and a posted run read, on
 * `/production/production-runs/:id`.
 */
@Component({
  selector: 'app-production-run-form-modal',
  templateUrl: './production-run-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    Select,
    Option,
    Datepicker,
    Alert,
    LocalizedPipe,
  ],
  providers: [
    provideFormStore<null, ProductionRunRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const data = inject<RunModalData>(DIALOG_DATA);

        return fb.group({
          productionOrderId: fb.control<ObjectId | null>(
            (data.orderId as ObjectId) ?? null,
            Validators.required,
          ),
          productionStageId: fb.control<ObjectId | null>(null, Validators.required),
          machineId: fb.control<ObjectId | null>(null),
          startedAt: fb.control(nowLocal()),
        });
      },
      submit: (value) => {
        const v = value as Record<string, unknown>;

        const body: ProductionRunPayload = {
          productionOrderId: v['productionOrderId'] as ObjectId,
          productionStageId: v['productionStageId'] as ObjectId,
          machineId: (v['machineId'] as ObjectId) || undefined,
          startedAt: String(v['startedAt'] ?? '').trim() || undefined,
        };

        return inject(ProductionRunsApi).create(body);
      },
      successToastKey: 'factory.productionRuns.saved',
      embedded: true,
    }),
  ],
})
export class ProductionRunFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    null,
    ProductionRunRow
  >;
  protected readonly form = this.store.form;

  private readonly machinesApi = inject(MachinesApi);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * The order rows the picker fetched, kept for their `productionLineId`.
   *
   * The lookup already carries it as a flat meta field — its repository says so:
   * "the fields the sheet needs to prefill without a second fetch". So the line
   * is read off the row rather than fetched again.
   */
  protected readonly orderRows = signal<{ _id: ObjectId; productionLineId?: ObjectId }[]>([]);

  /** The machines of the order's line, and only those. */
  protected readonly machines = signal<MachineRow[]>([]);

  private readonly orderId = toSignal(
    this.form.get('productionOrderId')!.valueChanges,
    { initialValue: this.form.get('productionOrderId')!.value as ObjectId | null },
  );

  /**
   * Derived from the form value, NOT from `(chosed)`.
   *
   * `(chosed)` fires on a user pick and not on a programmatic write — and this
   * modal can open with the order already chosen (`data.orderId`, from the
   * board's "record a run" action). Reading the control covers both.
   */
  private readonly lineId = computed<ObjectId | null>(() => {
    const id = this.orderId();
    if (!id) return null;
    const row = this.orderRows().find((r) => String(r._id) === String(id));
    return row?.productionLineId ?? null;
  });

  constructor() {
    let loadedFor: string | null = null;

    effect(() => {
      const line = this.lineId();
      const key = line ? String(line) : '';
      if (key === loadedFor) return;
      loadedFor = key;

      // A machine already picked belongs to the previous line. The server
      // refuses that combination, so clearing it is what the save would do
      // anyway — better here, where the operator can see it happen.
      this.form.get('machineId')!.setValue(null);
      this.machines.set([]);
      if (!line) return;

      this.machinesApi
        .forLine(line)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (rows) => this.machines.set(rows),
          error: () => this.machines.set([]),
        });
    });
  }
}
