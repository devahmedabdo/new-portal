import { DIALOG_DATA } from '@angular/cdk/dialog';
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
import { TranslocoDirective } from '@jsverse/transloco';
import { of, tap } from 'rxjs';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Datepicker, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { MaintenanceOrdersApi } from '../data-access/maintenance.api';
import {
  MaintenanceOrderPayload,
  MaintenanceOrderRow,
  maintenanceIsEditable,
} from '../data-access/maintenance.models';

interface OrderModalData {
  value: string;
}

interface OrderHolder {
  row: MaintenanceOrderRow | null;
}

/** An `InjectionToken`, never a bare `Symbol` — Angular stamps an id onto it. */
const ORDER_HOLDER = new InjectionToken<OrderHolder>('maintenance-order-holder', {
  providedIn: 'root',
  factory: () => ({ row: null }),
});

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Create, edit or read a maintenance work order.
 *
 * ## A completed order opens read-only
 *
 * The server refuses a PATCH on one, so an editable form would be a form whose
 * save always fails. The controls are disabled and the reason is stated.
 *
 * ## The parts list moves stock, but only at completion
 *
 * Lines added here are a PLAN. Nothing leaves the store until
 * `POST /:id/complete`, which is a different dialog with a different permission.
 * That is why this form can be saved freely with parts on it.
 *
 * **No line carries a price.** The ledger stamps `unitCost` from the item's
 * moving average at the moment of issue, and `partsCost` is recomputed from the
 * posted movement — so the figure is what the bearing actually cost. A price
 * typed here would be a second opinion about the same bearing, and the field
 * simply does not exist on the payload.
 *
 * A warehouse is required per line: the ledger has no default store, and
 * guessing one issues the part from the wrong place.
 */
@Component({
  selector: 'app-maintenance-order-form-modal',
  templateUrl: './maintenance-order-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Datepicker,
    Btn,
    Badge,
    Alert,
  ],
  providers: [
    provideFormStore<MaintenanceOrderRow | null, MaintenanceOrderRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          machineId: fb.control<ObjectId | null>(null, Validators.required),
          maintenanceType: fb.control('corrective'),
          priority: fb.control('medium'),
          maintenanceStatus: fb.control('draft'),
          description: fb.control('', Validators.required),
          scheduledFor: fb.control<string | null>(null),
          downtimeEventId: fb.control<ObjectId | null>(null),
          labourHours: fb.control<number>(0),
          labourRate: fb.control<number>(0),
          externalCost: fb.control<number>(0),
          workPerformed: fb.control(''),
          notes: fb.control(''),
          parts: fb.array<any>([]),
        });
      },
      load: () => {
        const { value } = inject<OrderModalData>(DIALOG_DATA);
        if (value === 'new') return of(null);

        const holder = inject(ORDER_HOLDER);
        return inject(MaintenanceOrdersApi)
          .get(value)
          .pipe(tap((row) => (holder.row = row)));
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              machineId: row.machineId,
              maintenanceType: row.maintenanceType,
              priority: row.priority,
              maintenanceStatus: row.maintenanceStatus,
              description: row.description,
              scheduledFor: row.scheduledFor ?? null,
              downtimeEventId: row.downtimeEventId ?? null,
              labourHours: row.labourHours ?? 0,
              labourRate: row.labourRate ?? 0,
              externalCost: row.externalCost ?? 0,
              workPerformed: row.workPerformed ?? '',
              notes: row.notes ?? '',
              parts: (row.parts ?? []).map((part) => ({
                itemId: part.itemId,
                quantity: part.quantity,
                warehouseId: part.warehouseId,
                lotId: part.lotId ?? null,
                notes: part.notes ?? '',
              })),
            }
          : {
              id: null,
              code: '',
              machineId: null,
              maintenanceType: 'corrective',
              priority: 'medium',
              maintenanceStatus: 'draft',
              description: '',
              scheduledFor: null,
              downtimeEventId: null,
              labourHours: 0,
              labourRate: 0,
              externalCost: 0,
              workPerformed: '',
              notes: '',
              parts: [],
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(MaintenanceOrdersApi);

        const body: MaintenanceOrderPayload = {
          machineId: v.machineId,
          maintenanceType: v.maintenanceType,
          priority: v.priority,
          description: String(v.description ?? '').trim(),
          ...(v.scheduledFor ? { scheduledFor: v.scheduledFor } : {}),
          ...(v.downtimeEventId ? { downtimeEventId: v.downtimeEventId } : {}),
          labourHours: num(v.labourHours),
          labourRate: num(v.labourRate),
          externalCost: num(v.externalCost),
          workPerformed: String(v.workPerformed ?? '').trim(),
          notes: String(v.notes ?? '').trim(),
          // Never a `unitCost`: the ledger owns that figure. Lines with no item
          // are dropped rather than sent — an empty row is somebody who clicked
          // "add" and changed their mind, not a part.
          parts: (v.parts ?? [])
            .filter((part: any) => part?.itemId && Number(part.quantity) > 0)
            .map((part: any) => ({
              itemId: part.itemId,
              quantity: num(part.quantity),
              warehouseId: part.warehouseId,
              ...(part.lotId ? { lotId: part.lotId } : {}),
              notes: String(part.notes ?? '').trim(),
            })),
        };

        // Only within the editable set; the server refuses the rest, and
        // `complete`/`cancel` are separate endpoints.
        if (['draft', 'scheduled', 'in_progress'].includes(v.maintenanceStatus)) {
          body.maintenanceStatus = v.maintenanceStatus;
        }

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.maintenanceOrders.saved',
      embedded: true,
    }),
  ],
})
export class MaintenanceOrderFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    MaintenanceOrderRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<OrderModalData>(DIALOG_DATA).value === 'new';

  private readonly api = inject(MaintenanceOrdersApi);
  private readonly holder = inject(ORDER_HOLDER);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<{
    types: string[];
    priorities: string[];
    statuses: string[];
  }>({ types: [], priorities: [], statuses: [] });

  protected readonly loaded = signal<MaintenanceOrderRow | null>(null);

  /** Only a plan may be edited. A completed order opens read-only. */
  protected readonly locked = computed(() => {
    const row = this.loaded();
    return !!row && !maintenanceIsEditable(row);
  });

  // Typed on the GROUP, not on the bare control: each row binds with
  // `[formGroup]="line"`, which needs a FormGroup rather than an
  // AbstractControl. See form-array-tracking.spec.ts.
  protected get parts(): FormArray<FormGroup> {
    return this.form.get('parts') as FormArray<FormGroup>;
  }

  private readonly fb = inject(NonNullableFormBuilder);

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    effect(() => {
      this.store.status();
      const row = this.holder.row;
      if (row && this.loaded() !== row) {
        this.loaded.set(row);
        // A completed or cancelled order is read-only: the server refuses the
        // PATCH, so an editable form would be one whose save always fails.
        if (!maintenanceIsEditable(row)) this.form.disable({ emitEvent: false });
      }
    });
  }

  protected addPart(): void {
    this.parts.push(
      this.fb.group({
        itemId: this.fb.control<ObjectId | null>(null),
        quantity: this.fb.control<number>(1),
        warehouseId: this.fb.control<ObjectId | null>(null),
        lotId: this.fb.control<ObjectId | null>(null),
        notes: this.fb.control(''),
      }),
    );
  }

  protected removePart(index: number): void {
    this.parts.removeAt(index);
  }
}
