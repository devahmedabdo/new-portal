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
  Datepicker,
  Kpi,
  Loading,
  Option,
  SaControl,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import { switchMap, tap } from 'rxjs';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { ViewField } from '../../../shared/view-field/view-field';
import { QualityInspectionsApi } from '../data-access/quality.api';
import {
  canCompleteInspection,
  decisionContradictsReadings,
  decisionTone,
  inspectionIsEditable,
  lineBoundLabel,
  overallResultOf,
  QualityDecision,
  QualityInspectionEnums,
  QualityInspectionLine,
  QualityInspectionPayload,
  QualityInspectionRow,
  verdictTone,
} from '../data-access/quality.models';

interface InspectionHolder {
  array: FormArray<FormGroup> | null;
  row: QualityInspectionRow | null;
}

const INSPECTION_HOLDER = new InjectionToken<InspectionHolder>(
  'quality-inspection-details-holder',
);

function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    qualityParameterId: fb.control<ObjectId | null>(null, Validators.required),
    value: fb.control<number | null>(null, Validators.required),
    notes: fb.control(''),
  });
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * One inspection sheet, whole (`/quality/inspections/:id`).
 *
 * ## Why this is a page and not the modal it replaced
 *
 * A sheet is OPENED when a reel is pulled for testing, and the readings arrive
 * one instrument at a time over the next hour. `createQualityInspectionSchema`
 * agrees — `lines` is optional. A dialog that demanded them all up front got a
 * sheet keyed afterwards from a paper note, which is the practice a quality
 * module exists to end.
 *
 * ## The bounds are the SERVER's, snapshotted
 *
 * Each line carries the limits it was judged against, copied from the parameter
 * at the moment the reading was written. The page never sends them: a client
 * that could state a bound could judge a reel against limits nobody set. It only
 * displays them, beside the verdict the server attached.
 *
 * ## The verdict is arithmetic; the DECISION is a person
 *
 * `overallResultOf` says whether every reading is inside its bounds. What to do
 * about it is `decision` — approve, reject, or quarantine — and it is a separate
 * endpoint with a separate permission, because keying readings and concluding
 * from them are two acts.
 *
 * **A decision that contradicts the readings needs a reason**, and the server
 * requires one: releasing a failing reel on concession is exactly the act
 * somebody is later asked to justify. The page asks for it before the button
 * works rather than letting the save bounce.
 */
@Component({
  selector: 'app-quality-inspection-details-page',
  templateUrl: './quality-inspection-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    ReactiveFormsModule,
    TranslocoDirective,
    HasPermDirective,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Datepicker,
    Card,
    Kpi,
    Badge,
    Btn,
    Alert,
    Loading,
    TooltipDirective,
    ViewField,
  ],
  providers: [
    {
      provide: INSPECTION_HOLDER,
      useFactory: (): InspectionHolder => ({ array: null, row: null }),
    },
    provideFormStore<QualityInspectionRow, QualityInspectionRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = fb.group({
          code: fb.control(''),
          lotId: fb.control<ObjectId | null>(null, Validators.required),
          productionRunId: fb.control<ObjectId | null>(null),
          inspectedAt: fb.control(''),
          grade: fb.control(''),
          notes: fb.control(''),
          lines: fb.array([] as FormGroup[]),
        });

        inject(INSPECTION_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      /* `paramMap`, not `snapshot` — the router reuses the component. */
      load: () => {
        const fb = inject(NonNullableFormBuilder);
        const holder = inject(INSPECTION_HOLDER);
        const api = inject(QualityInspectionsApi);

        return inject(ActivatedRoute).paramMap.pipe(
          switchMap((params) => api.get(params.get('id') as ObjectId)),
          tap((row) => {
            holder.row = row;
            const array = holder.array;
            if (!array) return;
            /*
             * Grown before the patch — `FormArray.patchValue` drops values past
             * the current length. A sheet opened with no readings starts with
             * ONE empty row, because a sheet with no rows reads as broken rather
             * than as a start.
             */
            const wanted = row.lines?.length ?? 0;
            while (array.length < wanted) array.push(lineGroup(fb));
            while (array.length > wanted) array.removeAt(array.length - 1);
            if (!array.length && inspectionIsEditable(row)) array.push(lineGroup(fb));
          }),
        );
      },
      toForm: (row) => ({
        code: row.code,
        lotId: row.lotId,
        productionRunId: row.productionRunId ?? null,
        inspectedAt: row.inspectedAt ? String(row.inspectedAt).slice(0, 10) : '',
        grade: row.grade ?? '',
        notes: row.notes ?? '',
        lines: (row.lines ?? []).map((line) => ({
          qualityParameterId: line.qualityParameterId,
          value: line.value,
          notes: line.notes ?? '',
        })),
      }),
      submit: (value) => {
        const v = value as Record<string, any>;
        const holder = inject(INSPECTION_HOLDER);

        const body: QualityInspectionPayload = {
          lotId: v['lotId'],
          productionRunId: v['productionRunId'] || undefined,
          inspectedAt: String(v['inspectedAt'] ?? '').trim() || undefined,
          grade: String(v['grade'] ?? '').trim() || undefined,
          notes: String(v['notes'] ?? '').trim() || undefined,
          /*
           * The bounds are absent: the server snapshots them from the parameter
           * as it stands right now, and a client that could state them could
           * judge a reel against limits nobody set.
           */
          lines: (v['lines'] ?? [])
            .filter((line: any) => line.qualityParameterId && num(line.value) !== null)
            .map((line: any) => ({
              qualityParameterId: line.qualityParameterId,
              value: num(line.value)!,
              notes: String(line.notes ?? '').trim() || undefined,
            })),
        };

        const code = String(v['code'] ?? '').trim().toUpperCase();
        if (code) body.code = code;

        return inject(QualityInspectionsApi).update(holder.row!._id, body);
      },
      successToastKey: 'factory.qualityInspections.saved',
      embedded: true,
    }),
  ],
})
export class QualityInspectionDetailsPage {
  protected readonly PERM = PERM;
  protected readonly boundLabel = lineBoundLabel;
  protected readonly verdictTone = verdictTone;
  protected readonly decisionTone = decisionTone;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    QualityInspectionRow,
    QualityInspectionRow
  >;
  protected readonly form = this.store.form;

  private readonly holder = inject(INSPECTION_HOLDER);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(QualityInspectionsApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly row = signal<QualityInspectionRow | null>(null);
  protected readonly completing = signal(false);

  protected readonly enums = signal<QualityInspectionEnums>({
    statuses: [],
    decisions: [],
  });

  /** The sign-off, held outside the form: it is a different endpoint. */
  protected readonly decision = signal<QualityDecision | null>(null);
  protected readonly decisionReason = signal('');

  /** A `FormArray` is not a signal, so the row count needs a tick. */
  private readonly formTick = signal(0);

  protected readonly loading = computed(() => this.store.status() === 'loading');

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }

  /** A completed sheet is a record — the server refuses the PATCH. */
  protected readonly readOnly = computed(() => {
    const row = this.row();
    return !row || !inspectionIsEditable(row);
  });

  protected readonly canComplete = computed(() => {
    const row = this.row();
    return !!row && canCompleteInspection(row);
  });

  /** Arithmetic over the SAVED lines: every reading inside its snapshotted bound. */
  protected readonly overall = computed(() => overallResultOf(this.row()?.lines));

  protected readonly savedLines = computed<QualityInspectionLine[]>(
    () => this.row()?.lines ?? [],
  );

  protected readonly lineCount = computed(() => {
    this.formTick();
    return this.lines.length;
  });

  protected readonly failedCount = computed(
    () => this.savedLines().filter((line) => line.result === 'fail').length,
  );

  /**
   * A decision against the readings.
   *
   * The server requires a reason in exactly this case, so the page asks for one
   * before the button works rather than letting the sign-off bounce.
   */
  protected readonly needsReason = computed(() =>
    decisionContradictsReadings(this.overall(), this.decision()),
  );

  protected readonly reasonMissing = computed(
    () => this.needsReason() && !this.decisionReason().trim(),
  );

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.formTick.update((n) => n + 1));

    effect(() => {
      if (this.store.status() !== 'loaded') return;

      const row = this.holder.row;
      if (!row || row === this.row()) return;

      this.row.set(row);
      this.decision.set(row.decision ?? null);
      this.decisionReason.set(row.decisionReason ?? '');
      if (!inspectionIsEditable(row)) this.form.disable({ emitEvent: false });
      else this.form.enable({ emitEvent: false });
      this.formTick.update((n) => n + 1);
    });
  }

  /** The saved line behind a form row — it carries the bounds and the verdict. */
  protected savedLine(index: number): QualityInspectionLine | null {
    return this.savedLines()[index] ?? null;
  }

  protected setDecision(value: string | null): void {
    this.decision.set((value as QualityDecision) || null);
  }

  protected setReason(event: Event): void {
    this.decisionReason.set((event.target as HTMLInputElement).value);
  }

  protected addLine(): void {
    if (!this.readOnly()) this.lines.push(lineGroup(this.fb));
  }

  protected removeLine(index: number): void {
    if (!this.readOnly()) this.lines.removeAt(index);
  }

  /**
   * Signs it off, and applies the decision to the lot.
   *
   * Its own endpoint and its own permission: keying readings and concluding from
   * them are two acts, and a release on concession is the one somebody is later
   * asked to justify.
   */
  protected complete(): void {
    const row = this.row();
    const decision = this.decision();
    if (!row || !decision || this.reasonMissing() || this.completing()) return;

    this.completing.set(true);
    this.api
      .complete(row._id, {
        decision,
        decisionReason: this.decisionReason().trim() || undefined,
        grade: String(this.form.get('grade')?.value ?? '').trim() || undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.completing.set(false);
          this.toaster.show({
            icon: 'check-mark',
            type: 'success',
            message: this.transloco.translate('factory.qualityInspections.completed'),
          });
          // Reload: completing stamps the decision and moves the lot's own
          // quality state, and the sheet becomes a record.
          this.store.reload();
        },
        error: () => this.completing.set(false),
      });
  }

  /** The reel this sheet judged. */
  protected openLot(): void {
    const id = this.row()?.lotId;
    if (!id) return;
    void this.router.navigate(['/inventory/stock-lots', id]);
  }

  protected remove(): void {
    const row = this.row();
    if (!row) return;

    void this.confirm
      .ask({
        titleKey: 'factory.qualityInspections.deleteTitle',
        messageKey: 'factory.qualityInspections.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          type: 'error',
          message: this.transloco.translate('factory.qualityInspections.deleted'),
        });
        void this.router.navigate(['/quality/inspections']);
      });
  }
}
