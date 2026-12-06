import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  Injector,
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
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalService, ModalShell } from '@space/ui-modal';
import { Alert, Btn, Combobox, Option, SaControl, Select, Tab, Tabs } from '@space/ui';
import { LangService, localize } from '@space/core-translate';
import { FORMULA_TOOLS } from '@lab-shared/catalogue';

import { RESULT_FLAGS, VALUE_TYPES, ValueType } from '../../../core/models/lis.enums';
import { ObjectId } from '../../../core/models/lis.models';
import {
  ParameterReferencesData,
  ParameterReferencesModal,
} from '../../reference-profiles/parameter-references-modal';
import { LabParametersApi } from '../data-access/test-catalog.api';
import {
  INPUT_TYPES,
  InputType,
  InterpretationRule,
  LabParameterPayload,
  LabParameterRow,
  LabParameterUsage,
} from '../data-access/test-catalog.models';

interface ParameterModalData {
  value: string;
}

/** Whether an input type reads the list — a fixed one, or suggestions. Mirrors the server's `takesOptions`. */
export function takesOptions(inputType: InputType): boolean {
  return inputType === 'select' || inputType === 'radio' || inputType === 'combo';
}

/** Options are edited as one line per value; the API takes an array. */
function linesOf(text: string): string[] {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

const blank = (value: number | null | undefined): number | null =>
  value === undefined || value === null || (value as unknown) === '' ? null : Number(value);

/**
 * The default as the form SHOWS it. A fixed list's picker shows "none" for a
 * value no longer on the list — an option just deleted from the lines above —
 * so that is what is saved, rather than a value nobody can see being refused.
 * A calculated parameter has none: its formula owns the value.
 */
export function defaultToSend(
  raw: string | number | null | undefined,
  inputType: InputType,
  options: string[],
  formula: string,
): string {
  const text = raw === null || raw === undefined ? '' : String(raw).trim();
  if (!text || formula) return '';
  if (inputType === 'select' || inputType === 'radio') {
    return options.find((option) => option.toLowerCase() === text.toLowerCase()) ?? '';
  }
  return text;
}

/**
 * Create / edit ONE reusable parameter — the definition every analysis that
 * measures it shares.
 *
 * Four tabs, each answering one question:
 *
 *  - **Definition** — what it is: name, code, unit, value type.
 *  - **Entry** — how it is typed: the input type, decimals, the pick-list, and
 *    the ENTRY bounds. Those bounds catch a typing slip; they are not the
 *    reference interval, and the form says so, because a technologist who
 *    believes the normal range blocks entry stops entering abnormal results.
 *  - **Calculation** — a formula over other parameters' codes, when the value
 *    is derived rather than measured.
 *  - **Interpretation** — what a word means, for qualitative results.
 *
 * Reference values (the intervals per population) open in their own modal once
 * the parameter exists — and the usage panel shows every analysis an edit here
 * will change.
 */
@Component({
  selector: 'app-lab-parameter-form-modal',
  templateUrl: './lab-parameter-form-modal.html',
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
    Combobox,
    Btn,
    Alert,
    Tabs,
    Tab,
  ],
  providers: [
    provideFormStore<LabParameterRow | null, LabParameterRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.control('', Validators.required),
          code: fb.control('', Validators.required),
          reportKey: fb.control(''),
          unit: fb.control(''),
          valueType: fb.control<ValueType>('numeric', Validators.required),
          inputType: fb.control<InputType>('number', Validators.required),
          decimals: fb.control<number | null>(null),
          entryMin: fb.control<number | null>(null),
          entryMax: fb.control<number | null>(null),
          // Named `options` so a 422 on `options` lands on this control.
          options: fb.control(''),
          // A string whatever the input type: it is posted as a typed value is.
          defaultValue: fb.control<string | number | null>(''),
          calculation: fb.group({
            formula: fb.control(''),
            precision: fb.control<number | null>(null),
          }),
          interpretation: fb.array<FormGroup>([]),
        });
      },
      load: () => {
        const { value } = inject<ParameterModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(LabParametersApi).get(value);
      },
      toForm: (row) => ({
        id: row?._id ?? null,
        name: row?.name ?? '',
        code: row?.code ?? '',
        reportKey: row?.reportKey ?? '',
        unit: row?.unit ?? '',
        valueType: row?.valueType ?? 'numeric',
        inputType: row?.inputType ?? 'number',
        decimals: row?.decimals ?? null,
        entryMin: row?.entryMin ?? null,
        entryMax: row?.entryMax ?? null,
        options: (row?.options ?? []).join('\n'),
        defaultValue: row?.defaultValue ?? '',
        calculation: {
          formula: row?.calculation?.formula ?? '',
          precision: row?.calculation?.precision ?? null,
        },
      }),
      submit: (value) => {
        const v = value as {
          id: ObjectId | null;
          name: string;
          code: string;
          reportKey: string;
          unit: string;
          valueType: ValueType;
          inputType: InputType;
          decimals: number | null;
          entryMin: number | null;
          entryMax: number | null;
          options: string;
          defaultValue: string | number | null;
          calculation: { formula: string; precision: number | null };
          interpretation: InterpretationRule[];
        };
        const api = inject(LabParametersApi);
        const formula = v.calculation.formula.trim();
        // A list only where the input reads one: a list changed to text sends
        // none, or its old values go on as the rule at entry.
        const options = takesOptions(v.inputType) ? linesOf(v.options) : [];
        const body: LabParameterPayload = {
          name: v.name.trim(),
          code: v.code.trim().toUpperCase(),
          // As typed: `WBCs` is not `WBCS`. Empty clears it, and the name prints.
          reportKey: v.reportKey.trim(),
          unit: v.unit.trim(),
          valueType: v.valueType,
          inputType: v.inputType,
          decimals: blank(v.decimals),
          entryMin: blank(v.entryMin),
          entryMax: blank(v.entryMax),
          options,
          defaultValue: defaultToSend(v.defaultValue, v.inputType, options, formula),
          // No formula → no calculation, rather than an empty one the server
          // would have to interpret.
          calculation: formula
            ? { formula, precision: blank(v.calculation.precision) }
            : null,
          interpretation: (v.interpretation ?? []).filter((rule) => rule.when?.trim()),
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.parameters.saved',
      embedded: true,
    }),
  ],
})
export class LabParameterFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<LabParameterRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ParameterModalData>(DIALOG_DATA).value === 'new';

  protected readonly valueTypes = VALUE_TYPES;
  protected readonly inputTypes = INPUT_TYPES;
  protected readonly flags = RESULT_FLAGS;
  /** Beside the formula: what it may read off the patient, and the ready-made eGFR. */
  protected readonly formulaTools = FORMULA_TOOLS;

  private readonly api = inject(LabParametersApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly modals = inject(ModalService);
  private readonly lang = inject(LangService);
  private readonly injector = inject(Injector);

  /** Every analysis this parameter's edits will reach. */
  protected readonly usage = signal<LabParameterUsage | null>(null);

  protected get rules(): FormArray<FormGroup> {
    return this.form.get('interpretation') as FormArray<FormGroup>;
  }

  constructor() {
    // Closes WITH the saved row, so an opener can link a parameter it just
    // asked for — the test form's "new parameter" does exactly that.
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((row) => this.dialogRef.close(row));

    // The list field leaves the page with its «required», but Angular does not
    // judge the control again: a list emptied and then changed to text kept the
    // form invalid, and Save never pressed, with nothing on screen to fix. Judged
    // again once the page has followed the new type.
    this.form
      .get('inputType')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() =>
        afterNextRender(() => this.form.get('options')?.updateValueAndValidity(), {
          injector: this.injector,
        }),
      );

    const { value } = inject<ParameterModalData>(DIALOG_DATA);
    if (value === 'new') return;

    // The rules are a FormArray, which `toForm` does not build — seed it from
    // the row the same way the lines of other editors are primed.
    this.api
      .get(value)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((row) => {
        this.rules.clear();
        for (const rule of row.interpretation ?? []) this.rules.push(this.ruleGroup(rule));
        this.rules.markAsPristine();
      });

    this.api
      .usage(value)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((usage) => this.usage.set(usage));
  }

  private ruleGroup(seed: Partial<InterpretationRule> = {}): FormGroup {
    return this.fb.group({
      when: this.fb.control(seed.when ?? ''),
      flag: this.fb.control(seed.flag ?? 'positive'),
    });
  }

  protected addRule(): void {
    this.rules.push(this.ruleGroup());
    this.rules.markAsDirty();
  }

  protected removeRule(index: number): void {
    this.rules.removeAt(index);
    this.rules.markAsDirty();
  }

  /**
   * Which control the default is picked with: the list itself for a fixed
   * list, yes/no for a boolean, suggestions for a combo — and none for a
   * calculated parameter, whose formula owns the value.
   */
  protected defaultKind(): 'list' | 'boolean' | 'combo' | 'number' | 'text' | null {
    if (String(this.form.get('calculation.formula')?.value ?? '').trim()) return null;
    const type = this.form.get('inputType')?.value as InputType;
    if (type === 'select' || type === 'radio') return 'list';
    if (type === 'boolean') return 'boolean';
    if (type === 'combo') return 'combo';
    if (type === 'number') return 'number';
    return 'text';
  }

  private optionCache: { text: string; list: string[] } = { text: '', list: [] };

  /**
   * The lines above as a list, kept while they are unchanged: it is an input
   * of the picker, and a fresh array on every pass would write it every pass.
   */
  protected optionList(): string[] {
    const text = String(this.form.get('options')?.value ?? '');
    if (text !== this.optionCache.text) this.optionCache = { text, list: linesOf(text) };
    return this.optionCache.list;
  }

  /** Whether the pick-list matters for the chosen input type. */
  protected needsOptions(): boolean {
    return takesOptions(this.form.get('inputType')?.value as InputType);
  }

  protected testName(test: unknown): string {
    const row = test as { name?: string; code?: string } | string;
    if (typeof row === 'string') return row;
    return row?.name || row?.code || '';
  }

  protected openReferences(): void {
    const id = this.form.get('id')?.value as ObjectId | null;
    if (!id) return;
    const raw = this.form.getRawValue() as {
      name: string;
      code: string;
      unit: string;
      valueType: ValueType;
    };
    this.modals.open(
      ParameterReferencesModal,
      {
        data: {
          parameterId: id,
          parameterLabel: `${raw.name} · ${raw.code}`,
          unit: raw.unit || null,
          valueType: raw.valueType,
        } satisfies ParameterReferencesData,
      },
      'top',
    );
  }
}
