import { DIALOG_DATA } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  computed,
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
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, SaControl, StatusChanger, TooltipDirective } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { formatQuantity } from '../../manufacturing/data-access/manufacturing.models';
import { CuttingPatternsApi } from '../data-access/slitting.api';
import {
  CuttingPatternPayload,
  CuttingPatternRow,
  rollCountOf,
  usedWidthOf,
} from '../data-access/slitting.models';

interface PatternModalData {
  value: string;
}

interface PatternHolder {
  array: FormArray<FormGroup> | null;
}

const PATTERN_HOLDER = new InjectionToken<PatternHolder>('cutting-pattern-holder');

function lineGroup(fb: NonNullableFormBuilder): FormGroup {
  return fb.group({
    /** Millimetres — the unit every slitter in this trade is set in. */
    width: fb.control<number | null>(null, [Validators.required, Validators.min(1)]),
    count: fb.control<number | null>(1, [Validators.required, Validators.min(1)]),
  });
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Create or edit a cutting pattern.
 *
 * ## `count`, not a repeated row
 *
 * "4 × 550" is how a slitter operator says it and how the machine's own display
 * reads. Four identical rows would say the same thing four times and give four
 * places for one of them to be edited by mistake.
 *
 * ## `designedForWidth` is a LABEL, and this form does not enforce it
 *
 * It records the reel the pattern was drawn for, so the picker can be scanned by
 * it — but the same "4 × 550" fits a 2,200 mm jumbo and does not fit an
 * 1,800 mm one, and the fit is checked on the cutting ORDER, where the reel is
 * actually known. Exceeding it is shown as a warning, never a refusal: a mill
 * keys the pattern first and finds the reel afterwards.
 *
 * ## The total is derived, here as on the server
 *
 * The sum of `width × count`, recomputed as it is typed. Nothing stores it — a
 * column would be a second answer free to disagree with the lines.
 */
@Component({
  selector: 'app-cutting-pattern-form-modal',
  templateUrl: './cutting-pattern-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Btn,
    Alert,
    TooltipDirective,
    StatusChanger,
  ],
  providers: [
    {
      provide: PATTERN_HOLDER,
      useFactory: (): PatternHolder => ({ array: null }),
    },
    provideFormStore<CuttingPatternRow | null, CuttingPatternRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);

        const group = fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          designedForWidth: fb.control<number | null>(null),
          description: fb.control(''),
          isActive: fb.control(true),
          lines: fb.array([] as FormGroup[]),
        });

        inject(PATTERN_HOLDER).array = group.get('lines') as FormArray<FormGroup>;
        return group;
      },
      load: () => {
        const { value } = inject<PatternModalData>(DIALOG_DATA);
        const fb = inject(NonNullableFormBuilder);
        const holder = inject(PATTERN_HOLDER);

        if (value === 'new') {
          holder.array?.push(lineGroup(fb));
          return of(null);
        }

        return inject(CuttingPatternsApi)
          .get(value)
          .pipe(
            tap((row) => {
              // Grown before the patch — `FormArray.patchValue` drops values
              // past the current length.
              const array = holder.array;
              if (!array) return;
              const wanted = row.lines?.length ?? 0;
              while (array.length < wanted) array.push(lineGroup(fb));
              while (array.length > wanted) array.removeAt(array.length - 1);
            }),
          );
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              designedForWidth: row.designedForWidth ?? null,
              description: row.description ?? '',
              isActive: row.isActive,
              lines: (row.lines ?? []).map((line) => ({
                width: line.width,
                count: line.count ?? 1,
              })),
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              designedForWidth: null,
              description: '',
              isActive: true,
              lines: [],
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(CuttingPatternsApi);

        const body: CuttingPatternPayload = {
          name: v.name,
          lines: (v.lines ?? [])
            .filter((line: any) => num(line.width) !== null)
            .map((line: any) => ({
              width: num(line.width)!,
              count: Math.max(1, Math.trunc(num(line.count) ?? 1)),
            })),
          designedForWidth: num(v.designedForWidth),
          description: String(v.description ?? '').trim(),
          isActive: Boolean(v.isActive),
        };

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.cuttingPatterns.saved',
      embedded: true,
    }),
  ],
})
export class CuttingPatternFormModal {
  protected readonly quantity = formatQuantity;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    CuttingPatternRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<PatternModalData>(DIALOG_DATA).value === 'new';

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  private readonly formTick = signal(0);

  protected get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }

  private readonly lineValues = computed(() => {
    this.formTick();
    return this.lines.controls.map((line) => ({
      width: Number(line.get('width')?.value) || 0,
      count: Number(line.get('count')?.value) || 0,
    }));
  });

  /** `Σ (width × count)` — the sum of the lines, and nothing else. */
  protected readonly totalWidth = computed(() => usedWidthOf(this.lineValues()));

  protected readonly rollCount = computed(() => rollCountOf(this.lineValues()));

  /**
   * Wider than the reel it names — a WARNING, because the label is not a
   * constraint and the mill keys the pattern before it finds the reel.
   */
  protected readonly exceedsDesign = computed(() => {
    this.formTick();
    const design = Number(this.form.get('designedForWidth')?.value) || 0;
    return Boolean(design) && this.totalWidth() > design;
  });

  /** What is left across the named reel, when one is named. */
  protected readonly designTrim = computed(() => {
    this.formTick();
    const design = Number(this.form.get('designedForWidth')?.value) || 0;
    if (!design) return null;
    return Math.round((design - this.totalWidth()) * 100) / 100;
  });

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.formTick.update((n) => n + 1));
  }

  protected addLine(): void {
    this.lines.push(lineGroup(this.fb));
  }

  /** The server requires at least one line, so the last one cannot go. */
  protected removeLine(index: number): void {
    if (this.lines.length > 1) this.lines.removeAt(index);
  }

  /** One line's contribution: `width × count`, shown as it is typed. */
  protected lineTotal(index: number): number {
    const line = this.lineValues()[index];
    if (!line) return 0;
    return Math.round(line.width * line.count * 100) / 100;
  }
}
