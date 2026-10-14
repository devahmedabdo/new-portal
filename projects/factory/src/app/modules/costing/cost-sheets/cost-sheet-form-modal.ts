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
  FormsModule,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of, tap } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Kpi,
  Option,
  SaControl,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import { LocalizedPipe } from '@space/core-translate';

import { ObjectId } from '../../../core/models/erp.models';
import { formatQuantity } from '../../manufacturing/data-access/manufacturing.models';
import { CostSheetsApi } from '../data-access/costing.api';
import { MoneyPipe } from '../../../shared/money.pipe';
import {
  actualOfType,
  canApprove,
  CostComponentType,
  CostSheetLine,
  CostSheetPayload,
  CostSheetRow,
  keyedLines,
  linesOfType,
  sheetIsEditable,
  sheetTone,
  shareOfTotal,
  sourceTone,
  typesPresent,
  unfilledKeyedLines,
  varianceOfType,
  varianceTone,
  yieldPercentOf,
} from '../data-access/costing.models';

interface SheetModalData {
  value: string;
  /** Pre-selects the order when the production board sends somebody here. */
  orderId?: string;
}

interface SheetHolder {
  row: CostSheetRow | null;
}

const SHEET_HOLDER = new InjectionToken<SheetHolder>('cost-sheet-holder');

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * A cost sheet: mostly a document to read, with three things to do.
 *
 * ## The form is tiny because almost everything is computed
 *
 * Order, date and a note. The drivers, the material cost, every line and every
 * total come from `process`, which reads the ledger, the posted runs and the
 * component catalogue. There are deliberately no inputs for them: a client that
 * could set the total could quote a cost per ton the ledger never supported.
 *
 * ## The keyed actuals are the one interactive part
 *
 * An `actual`-basis component carries no rate and nothing can derive its figure
 * — an energy bill, a meter reading, an allocation. The form collects them and
 * `process` takes them. Leaving one at zero understates the cost per ton, so the
 * screen says so rather than looking finished.
 *
 * ## Every rate shown is the LINE's snapshot
 *
 * Never re-fetched from the component catalogue: raising a tariff does not
 * re-price a processed sheet, so the two legitimately differ and a screen that
 * re-fetched would contradict the document it is rendering.
 *
 * ## `wasteCost` sits apart from the total, on purpose
 *
 * The material is already in the total, having been issued. This is the same
 * money looked at as a loss, and putting it in a column that sums with the
 * others would invite exactly the double-count production execution made once.
 */
@Component({
  selector: 'app-cost-sheet-form-modal',
  templateUrl: './cost-sheet-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    ReactiveFormsModule,
    Card,
    Kpi,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Btn,
    Badge,
    Alert,
    TooltipDirective,
    LocalizedPipe,
    MoneyPipe,
  ],
  providers: [
    {
      provide: SHEET_HOLDER,
      useFactory: (): SheetHolder => ({ row: null }),
    },
    provideFormStore<CostSheetRow | null, CostSheetRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const data = inject<SheetModalData>(DIALOG_DATA);

        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          productionOrderId: fb.control<ObjectId | null>(
            data.orderId ?? null,
            Validators.required,
          ),
          costDate: fb.control(today(), Validators.required),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<SheetModalData>(DIALOG_DATA);
        const holder = inject(SHEET_HOLDER);

        if (value === 'new') return of(null);

        return inject(CostSheetsApi)
          .get(value)
          .pipe(tap((row) => (holder.row = row)));
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              productionOrderId: row.productionOrderId,
              costDate: row.costDate ? row.costDate.slice(0, 10) : today(),
              notes: row.notes ?? '',
            }
          : {
              id: null,
              code: '',
              productionOrderId:
                (inject<SheetModalData>(DIALOG_DATA).orderId as any) ?? null,
              costDate: today(),
              notes: '',
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(CostSheetsApi);

        const body: CostSheetPayload = {
          productionOrderId: v.productionOrderId,
          costDate: String(v.costDate ?? '').trim() || undefined,
          notes: String(v.notes ?? '').trim() || undefined,
        };

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.costSheets.saved',
      embedded: true,
    }),
  ],
})
export class CostSheetFormModal {
  protected readonly quantity = formatQuantity;
  protected readonly tone = sheetTone;
  protected readonly varianceTone = varianceTone;
  protected readonly sourceTone = sourceTone;
  protected readonly linesOfType = linesOfType;
  protected readonly actualOfType = actualOfType;
  protected readonly varianceOfType = varianceOfType;
  protected readonly shareOfTotal = shareOfTotal;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    CostSheetRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<SheetModalData>(DIALOG_DATA).value === 'new';

  private readonly holder = inject(SHEET_HOLDER);
  private readonly api = inject(CostSheetsApi);
  private readonly toaster = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loaded = signal<CostSheetRow | null>(null);

  /**
   * The keyed figures, held outside the reactive form.
   *
   * Their keys are not known until the sheet has been processed once — they are
   * whichever components the factory configured with an `actual` basis — so a
   * declared form group could not describe them.
   */
  protected readonly keyed = signal<Map<string, number>>(new Map());

  protected readonly readOnly = computed(() => {
    const row = this.loaded();
    return Boolean(row) && !sheetIsEditable(row!);
  });

  /** Which buckets this sheet has lines for — the report's own vocabulary. */
  protected readonly types = computed<CostComponentType[]>(() =>
    typesPresent(this.loaded()),
  );

  protected readonly keyedRows = computed(() => keyedLines(this.loaded()));

  /** A keyed line still at zero understates the cost per ton by that much. */
  protected readonly unfilled = computed(
    () => unfilledKeyedLines(this.loaded()).length,
  );

  protected readonly yieldPercent = computed(() =>
    yieldPercentOf(this.loaded()),
  );

  protected readonly processed = computed(() =>
    Boolean(this.loaded()?.processedAt),
  );

  protected readonly canApprove = computed(() => {
    const row = this.loaded();
    return Boolean(row) && canApprove(row!);
  });

  constructor() {
    effect(() => {
      this.store.status();
      const row = this.holder.row;
      if (row && this.loaded() !== row) {
        this.adopt(row);
        if (!sheetIsEditable(row)) this.form.disable({ emitEvent: false });
      }
    });
  }

  /** The rate the sheet was processed with — never the catalogue's today. */
  protected rateOf(line: CostSheetLine): string {
    if (line.rate === null || line.rate === undefined) return '—';
    return `${line.rate}${line.rateUnit ? ' / ' + line.rateUnit : ''}`;
  }

  protected keyedValue(line: CostSheetLine): number {
    const id = String(line.costComponentId ?? '');
    // The edited value where there is one, and the stored figure otherwise —
    // `??` first, so a deliberate zero is kept rather than falling through to
    // the sheet's own number.
    const edited = this.keyed().get(id);
    return edited ?? (Number(line.actualAmount) || 0);
  }

  /**
   * Records a typed figure.
   *
   * Takes the VALUE rather than the DOM event: `sa-control` is a
   * ControlValueAccessor and emits through `ngModelChange`, so reading
   * `event.target.value` would read `undefined` off a component instance.
   */
  protected setKeyed(line: CostSheetLine, value: unknown): void {
    const id = String(line.costComponentId ?? '');
    if (!id) return;
    const next = new Map(this.keyed());
    next.set(id, Number(value) || 0);
    this.keyed.set(next);
  }

  /**
   * Runs the arithmetic again, with whatever has been keyed.
   *
   * Wholesale and repeatable: a sheet drawn before the last run posted is fixed
   * by pressing this. The keyed figures are sent explicitly so an edit takes
   * effect; anything untouched survives on the server side regardless.
   */
  protected process(): void {
    const row = this.loaded();
    if (!row || this.readOnly()) return;

    const actuals = [...this.keyed().entries()].map(([costComponentId, amount]) => ({
      costComponentId,
      amount,
    }));

    this.api
      .process(row._id, actuals.length ? { actuals } : {})
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((updated) => {
        this.adopt(updated);
        this.toaster.show({ icon: 'check-mark', message: '', type: 'success' });
      });
  }

  /** Freezes the figures. Refused before the sheet has been processed. */
  protected approve(): void {
    const row = this.loaded();
    if (!row) return;

    this.api
      .approve(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((updated) => {
        this.adopt(updated);
        this.form.disable({ emitEvent: false });
      });
  }

  /**
   * Takes a server response as the sheet, and seeds the keyed inputs from it.
   *
   * Seeded from the RESPONSE rather than kept from the form, so a re-process
   * shows what the server actually stored — which is the only way the screen
   * and the document can be guaranteed to agree.
   */
  private adopt(row: CostSheetRow): void {
    this.loaded.set(row);
    const next = new Map<string, number>();
    for (const line of keyedLines(row)) {
      const id = String(line.costComponentId ?? '');
      if (id) next.set(id, Number(line.actualAmount) || 0);
    }
    this.keyed.set(next);
  }
}
