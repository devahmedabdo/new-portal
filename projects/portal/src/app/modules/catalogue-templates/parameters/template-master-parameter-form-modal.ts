import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  Injectable,
  Injector,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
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
import { Alert, Btn, Combobox, Option, SaControl, Select, Selection, Tab, Tabs } from '@space/ui';
import { FORMULA_TOOLS, suggestParameterCode } from '@lab-shared/catalogue';
import { LangService, localize } from '@space/core-translate';

import { LocalizedText, ObjectId } from '../../../core/models/admin.models';
import { TemplateParametersApi } from '../data-access/catalogue-templates.api';
import {
  INPUT_TYPES,
  InputType,
  RESULT_FLAGS,
  ResultFlag,
  TemplateInterpretationRule,
  TemplateMasterParameterPayload,
  TemplateMasterParameterRow,
  TemplateParameterUsage,
  TemplateReference,
  VALUE_TYPES,
  ValueType,
} from '../data-access/catalogue-templates.models';

interface MasterParameterModalData {
  value: string;
}

/**
 * The loaded row, carried out of `load`.
 *
 * `FormStore` exposes the form and not the record, and its `toForm` is applied
 * with `patchValue` — which cannot grow a FormArray. The intervals and the
 * interpretation rules therefore have to be seeded from the row itself. This
 * holder is the pattern CLAUDE.md prescribes for that: fill it in `load`, read
 * it from an effect once the store reports `loaded`. A `queueMicrotask` would
 * run before the request returns and read null.
 */
@Injectable()
class LoadedMasterParameter {
  readonly row = signal<TemplateMasterParameterRow | null>(null);
}

interface ReferenceFormValue {
  profile: ObjectId;
  normalFrom: number | null;
  normalTo: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  textOptions: string;
  displayText: string;
}

interface MasterFormValue {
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
  formula: string;
  precision: number | null;
  isActive: boolean;
  needsReview: boolean;
  reviewNote: string;
  references: ReferenceFormValue[];
  interpretation: { when: string; flag: ResultFlag }[];
}

const isBlank = (value: unknown) =>
  value === null || value === undefined || (value as string) === '';
const numberOrUndefined = (value: number | null) => (isBlank(value) ? undefined : Number(value));
const lines = (text: string) =>
  String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
/** Whether an input type reads the list — a fixed one, or suggestions. Mirrors the server's `takesOptions`. */
export function takesOptions(inputType: InputType): boolean {
  return inputType === 'select' || inputType === 'radio' || inputType === 'combo';
}

/**
 * The default as the form SHOWS it. A fixed list's picker shows "none" for a
 * value no longer on the list, so that is what is saved; a calculated
 * parameter has none — its formula owns the value. The lab app's parameter
 * form sends it the same way.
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

const csv = (text: string) =>
  String(text ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

/**
 * Create or edit ONE master parameter — the platform definition every template
 * analysis that measures it links to.
 *
 * Six tabs, each answering one question:
 *
 *  - **Definition** — what it is.
 *  - **Entry** — how a value is typed, and the ENTRY bounds. Those bounds catch
 *    a typing slip; they are not the reference interval, and the tab says so,
 *    because an operator who thinks they are will set them to the normal range
 *    and every laboratory will be unable to enter an abnormal result.
 *  - **Calculation** — a formula over other parameters' codes.
 *  - **Interpretation** — what a word means, for qualitative results.
 *  - **Reference intervals** — per population. `isValidated` is never offered:
 *    a template interval reaches a lab unvalidated, and only the lab can confirm
 *    it against its own analyser and method.
 *  - **Review** — the migration's flag, cleared once somebody has looked.
 *
 * The code is locked once the parameter exists: formulas name it, and the
 * import matches on it.
 */
@Component({
  selector: 'app-template-master-parameter-form-modal',
  templateUrl: './template-master-parameter-form-modal.html',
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
    Selection,
    Btn,
    Alert,
    Tabs,
    Tab,
  ],
  providers: [
    LoadedMasterParameter,
    provideFormStore<TemplateMasterParameterRow | null, TemplateMasterParameterRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.control('', Validators.required),
          code: fb.control('', [Validators.required, Validators.pattern(/^[A-Za-z0-9_%.-]+$/)]),
          // What the report prints instead of the name. Free text on purpose:
          // it is an abbreviation, not an identifier.
          reportKey: fb.control(''),
          unit: fb.control(''),
          valueType: fb.control<ValueType>('numeric', Validators.required),
          inputType: fb.control<InputType>('number', Validators.required),
          decimals: fb.control<number | null>(null),
          entryMin: fb.control<number | null>(null),
          entryMax: fb.control<number | null>(null),
          // Named `options` so a 422 on `options` lands on this control.
          options: fb.control(''),
          // Where a new result starts — `Yellow`. Copied to a lab on import.
          defaultValue: fb.control<string | number | null>(''),
          formula: fb.control(''),
          precision: fb.control<number | null>(null),
          isActive: fb.control(true),
          needsReview: fb.control(false),
          reviewNote: fb.control(''),
          references: fb.array<FormGroup>([]),
          interpretation: fb.array<FormGroup>([]),
        });
      },
      load: () => {
        const { value } = inject<MasterParameterModalData>(DIALOG_DATA);
        const holder = inject(LoadedMasterParameter);
        return value === 'new'
          ? of(null)
          : inject(TemplateParametersApi)
              .get(value)
              .pipe(tap((row) => holder.row.set(row)));
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              code: row.code,
              reportKey: row.reportKey ?? '',
              unit: row.unit ?? '',
              valueType: row.valueType,
              inputType: row.inputType ?? 'number',
              decimals: row.decimals ?? null,
              entryMin: row.entryMin ?? null,
              entryMax: row.entryMax ?? null,
              options: (row.options ?? []).join('\n'),
              defaultValue: row.defaultValue ?? '',
              formula: row.calculation?.formula ?? '',
              precision: row.calculation?.precision ?? null,
              isActive: row.isActive !== false,
              needsReview: Boolean(row.needsReview),
              reviewNote: row.reviewNote ?? '',
            }
          : {
              id: null,
              name: '',
              code: '',
              reportKey: '',
              unit: '',
              valueType: 'numeric',
              inputType: 'number',
              decimals: null,
              entryMin: null,
              entryMax: null,
              options: '',
              defaultValue: '',
              formula: '',
              precision: null,
              isActive: true,
              needsReview: false,
              reviewNote: '',
            },
      submit: (value) => {
        const v = value as unknown as MasterFormValue;
        const api = inject(TemplateParametersApi);
        const formula = v.formula.trim();
        // A list only where the input reads one: a list changed to text sends
        // none, or every laboratory that imports it is held to the old values.
        const options = takesOptions(v.inputType) ? lines(v.options) : [];

        const body: TemplateMasterParameterPayload = {
          name: v.name,
          code: v.code.trim().toUpperCase(),
          // Sent even when empty: `''` is how the server is told to clear it.
          reportKey: v.reportKey.trim(),
          unit: v.unit.trim(),
          valueType: v.valueType,
          inputType: v.inputType,
          ...(numberOrUndefined(v.decimals) !== undefined ? { decimals: numberOrUndefined(v.decimals) } : {}),
          ...(numberOrUndefined(v.entryMin) !== undefined ? { entryMin: numberOrUndefined(v.entryMin) } : {}),
          ...(numberOrUndefined(v.entryMax) !== undefined ? { entryMax: numberOrUndefined(v.entryMax) } : {}),
          options,
          // Sent even when empty: `''` clears it.
          defaultValue: defaultToSend(v.defaultValue, v.inputType, options, formula),
          ...(formula
            ? {
                calculation: {
                  formula,
                  ...(numberOrUndefined(v.precision) !== undefined
                    ? { precision: numberOrUndefined(v.precision) }
                    : {}),
                },
              }
            : {}),
          interpretation: (v.interpretation ?? [])
            .filter((rule) => rule.when?.trim())
            .map((rule): TemplateInterpretationRule => ({ when: rule.when.trim(), flag: rule.flag })),
          references: (v.references ?? [])
            .filter((reference) => reference.profile)
            .map((reference): TemplateReference => ({
              profile: reference.profile,
              // Absent bounds are omitted, not sent as null: an interval with no
              // upper bound is real, and null would read as "cleared".
              ...(numberOrUndefined(reference.normalFrom) !== undefined
                ? { normalFrom: numberOrUndefined(reference.normalFrom) }
                : {}),
              ...(numberOrUndefined(reference.normalTo) !== undefined
                ? { normalTo: numberOrUndefined(reference.normalTo) }
                : {}),
              ...(numberOrUndefined(reference.criticalLow) !== undefined
                ? { criticalLow: numberOrUndefined(reference.criticalLow) }
                : {}),
              ...(numberOrUndefined(reference.criticalHigh) !== undefined
                ? { criticalHigh: numberOrUndefined(reference.criticalHigh) }
                : {}),
              ...(csv(reference.textOptions).length ? { textOptions: csv(reference.textOptions) } : {}),
              ...(reference.displayText?.trim() ? { displayText: reference.displayText.trim() } : {}),
              // `isValidated` is never sent — only a laboratory may validate.
            })),
          isActive: v.isActive,
          needsReview: v.needsReview,
          ...(v.reviewNote.trim() ? { reviewNote: v.reviewNote.trim() } : {}),
        };

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'portal.catalogue.parameters.saved',
      embedded: true,
    }),
  ],
})
export class TemplateMasterParameterFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    TemplateMasterParameterRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<MasterParameterModalData>(DIALOG_DATA).value === 'new';

  protected readonly valueTypes = VALUE_TYPES;
  protected readonly inputTypes = INPUT_TYPES;
  protected readonly flags = RESULT_FLAGS;
  /** Beside the formula: what it may read off the patient, and the ready-made eGFR. */
  protected readonly formulaTools = FORMULA_TOOLS;

  private readonly api = inject(TemplateParametersApi);
  private readonly holder = inject(LoadedMasterParameter);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly lang = inject(LangService);
  private readonly injector = inject(Injector);

  /** Every template analysis an edit here reaches. */
  protected readonly usage = signal<TemplateParameterUsage | null>(null);

  private seeded = false;

  private readonly valueType = toSignal(this.form.get('valueType')!.valueChanges, {
    initialValue: this.form.get('valueType')!.value as ValueType,
  });
  private readonly inputType = toSignal(this.form.get('inputType')!.valueChanges, {
    initialValue: this.form.get('inputType')!.value as InputType,
  });

  protected get references(): FormArray<FormGroup> {
    return this.form.get('references') as FormArray<FormGroup>;
  }

  protected get rules(): FormArray<FormGroup> {
    return this.form.get('interpretation') as FormArray<FormGroup>;
  }

  constructor() {
    // Closes WITH the saved row (truthy, so `if (saved)` callers are unchanged),
    // so the test form's "new parameter" can link what it just created.
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((row) => this.dialogRef.close(row ?? true));

    // The list field leaves the page with its «required», but Angular does not
    // judge the control again: a list emptied and then changed to text kept the
    // form invalid, and Save never pressed. Judged again once the page follows.
    this.form
      .get('inputType')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() =>
        afterNextRender(() => this.form.get('options')?.updateValueAndValidity(), {
          injector: this.injector,
        }),
      );

    // Seed the arrays once, from the row `load` carried out.
    effect(() => {
      if (this.seeded || this.store.status() !== 'loaded') return;
      const row = this.holder.row();
      if (!row) return;
      this.seeded = true;
      this.references.clear();
      for (const reference of row.references ?? []) this.references.push(this.referenceGroup(reference));
      this.rules.clear();
      for (const rule of row.interpretation ?? []) this.rules.push(this.ruleGroup(rule));
      this.references.markAsPristine();
      this.rules.markAsPristine();
    });

    const { value } = inject<MasterParameterModalData>(DIALOG_DATA);
    if (value === 'new') this.suggestCodeFromName();
    if (value !== 'new') {
      // The code is the import's and the formulas' key: locked once it exists.
      this.form.get('code')?.disable();
      this.api
        .usage(value)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (usage) => this.usage.set(usage), error: () => this.usage.set(null) });
    }
  }

  /**
   * Fills the code and the report key from the NAME while nobody has typed in
   * them — `Platelet Count` gives `PLT`.
   *
   * A suggestion, not a rule: it stops at the first character the operator
   * types into either field (`pristine` is exactly that question), and the
   * server still refuses a code another parameter already has. New parameters
   * only — an existing code is locked, because formulas name it.
   */
  private suggestCodeFromName(): void {
    const name = this.form.get('name')!;
    const code = this.form.get('code')!;
    const reportKey = this.form.get('reportKey')!;

    name.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      const suggestion = suggestParameterCode(String(value ?? ''));
      if (code.pristine) code.setValue(suggestion, { emitEvent: false });
      if (reportKey.pristine) reportKey.setValue(suggestion, { emitEvent: false });
    });
  }

  /** Numeric bounds only make sense for measured values. */
  protected isNumeric(): boolean {
    const type = this.valueType();
    return type === 'numeric' || type === 'ratio';
  }

  protected needsOptions(): boolean {
    return takesOptions(this.inputType());
  }

  /**
   * Which control the default is picked with: the list itself for a fixed
   * list, yes/no for a boolean, suggestions for a combo — and none for a
   * calculated parameter, whose formula owns the value.
   */
  protected defaultKind(): 'list' | 'boolean' | 'combo' | 'number' | 'text' | null {
    if (String(this.form.get('formula')?.value ?? '').trim()) return null;
    const type = this.inputType();
    if (type === 'select' || type === 'radio') return 'list';
    if (type === 'boolean') return 'boolean';
    if (type === 'combo') return 'combo';
    if (type === 'number') return 'number';
    return 'text';
  }

  private optionCache: { text: string; list: string[] } = { text: '', list: [] };

  /** The lines of the pick-list, kept while unchanged — an input of the picker. */
  protected optionList(): string[] {
    const text = String(this.form.get('options')?.value ?? '');
    if (text !== this.optionCache.text) this.optionCache = { text, list: lines(text) };
    return this.optionCache.list;
  }

  protected testName(test: TemplateParameterUsage['tests'][number]['test']): string {
    if (typeof test === 'string') return test;
    return test?.name || test?.code || '';
  }

  // ----- intervals ----------------------------------------------------------

  private referenceGroup(reference?: TemplateReference): FormGroup {
    return this.fb.group({
      profile: this.fb.control<ObjectId>(reference?.profile ?? '', Validators.required),
      normalFrom: this.fb.control<number | null>(reference?.normalFrom ?? null),
      normalTo: this.fb.control<number | null>(reference?.normalTo ?? null),
      criticalLow: this.fb.control<number | null>(reference?.criticalLow ?? null),
      criticalHigh: this.fb.control<number | null>(reference?.criticalHigh ?? null),
      /** Comma-separated: the values considered NORMAL for a text result. */
      textOptions: this.fb.control((reference?.textOptions ?? []).join(', ')),
      displayText: this.fb.control(reference?.displayText ?? ''),
    });
  }

  protected addReference(): void {
    this.references.push(this.referenceGroup());
    this.references.markAsDirty();
  }

  protected removeReference(index: number): void {
    this.references.removeAt(index);
    this.references.markAsDirty();
  }

  // ----- interpretation -----------------------------------------------------

  private ruleGroup(rule?: Partial<TemplateInterpretationRule>): FormGroup {
    return this.fb.group({
      when: this.fb.control(rule?.when ?? ''),
      flag: this.fb.control<ResultFlag>(rule?.flag ?? 'positive'),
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
}
