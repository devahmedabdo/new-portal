import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import {
  effect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  InjectionToken,
  WritableSignal,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormArray,
  FormControl,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { finalize, of, tap } from 'rxjs';
import {
  isLinked,
  moveItem,
  newSectionId,
  parameterFromTest,
  QuickParameterBlocker,
  QuickParameterPayload,
  quickParameterBlocker,
  sectionNameTaken,
  CLINICAL_QUESTIONS,
  ClinicalQuestionKey,
  TUBES,
  TubeCode,
} from '@lab-shared/catalogue';
import { ApiError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalService, ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Icon, Option, SaControl, Select, Selection, Tab, Tabs, TooltipDirective } from '@space/ui';
import { LangService, localize } from '@space/core-translate';

import { SAMPLE_TYPES } from '../../../core/models/lis.enums';
import {
  TestInterpretationRule,
  InterpretationRules,
  interpretationRuleGroup,
  interpretationRulesArray,
  interpretationRulesPayload,
} from '@lab-shared/reports';

import { LocalizedText, ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import {
  ParameterReferencesData,
  ParameterReferencesModal,
} from '../../reference-profiles/parameter-references-modal';
import { TestDefinitionsApi } from '../data-access/test-catalog.api';
import {
  InputType,
  LabParameterRow,
  TestDefinitionPayload,
  TestDefinitionRow,
  TestParameter,
  TestSection,
  categoryId,
} from '../data-access/test-catalog.models';
import { LabParameterFormModal } from '../parameters/lab-parameter-form-modal';

interface TestModalData {
  value: string;
}

/**
 * The test's sections, held OUTSIDE the form store on purpose.
 *
 * A FormArray filled after the store has captured its baseline reads as an
 * unsaved change the moment the modal opens; and on an existing test sections
 * save on their own anyway. `submit` reads this for a create.
 */
const TEST_SECTIONS = new InjectionToken<WritableSignal<TestSection[]>>('TEST_SECTIONS');

/**
 * The analysis's interpretation rules, held outside the store for the reason
 * the sections are: an array filled after the store took its baseline would
 * read as an unsaved change the moment the modal opened. The editor writes the
 * payload here as it is edited, and `submit` sends whatever is here.
 */
const TEST_INTERPRETATIONS = new InjectionToken<WritableSignal<TestInterpretationRule[] | null>>(
  'TEST_INTERPRETATIONS',
);

/**
 * The ready-made notes result entry offers beside the note — held outside the
 * store as the rules are, and sent only once someone edited them.
 */
const TEST_PRESET_COMMENTS = new InjectionToken<WritableSignal<string[] | null>>('TEST_PRESET_COMMENTS');

/** One lookup row from `GET /lab-parameters/lookup`, meta fields spread in. */
interface ParameterOption {
  _id: ObjectId;
  label: string;
  name?: string;
  code?: string;
  unit?: string;
  inputType?: InputType;
}

/** One row of the parameters tab, as the FormArray holds it. */
interface RowValue {
  link: ObjectId | null;
  /** The parameter's id — null for a row still to be made from the test. */
  parameter: ObjectId | null;
  /** Set only for a row made from the test, waiting for the save to create it. */
  inline: QuickParameterPayload | null;
  name: string;
  code: string;
  unit: string;
  inputType?: InputType;
  isCalculated: boolean;
  required: boolean;
  visible: boolean;
  printPrevious: boolean;
  showInEntry: boolean;
  showTrend: boolean;
  /** The section's `_id`, or `''` for none — the picker's "none" option needs a value. */
  section: string;
}

/**
 * Create / edit a test definition, and choose which parameters it measures.
 *
 * ## An analysis does not define its parameters — it links them
 *
 * Parameters are defined ONCE, in the Parameters catalogue: name, unit, how the
 * value is typed, the pick-list, the formula, the reference intervals. This tab
 * only says which of them this test measures, in what order, under which
 * section, whether each is required, and whether it prints.
 *
 * Three ways to add one, the same three the portal offers for template tests
 * (both follow `@lab-shared/catalogue`):
 *
 *  - **Link** an existing parameter from the picker.
 *  - **New parameter** — define it, and it is linked when the form closes.
 *  - **Create from this test** — for the common one-analyte test: a parameter
 *    named after the test, taking its code. The server links the parameter that
 *    already has that code, untouched, or creates it; it never duplicates or
 *    overwrites one.
 *
 * ## Sections
 *
 * The headings the report groups the parameters under — a urine analysis's
 * Physical, Chemical and Microscopic examinations. On a new test they ride along
 * in the create, with ids minted here so each parameter can name its section in
 * the same save. On an existing test each change saves at once, so the section
 * pickers only ever offer a section the server knows.
 *
 * On CREATE the rows ride along in the body. On EDIT every change is saved as it
 * happens, so there is no row somebody changed and forgot to save.
 */
@Component({
  selector: 'app-test-form-modal',
  templateUrl: './test-form-modal.html',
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
    Selection,
    Badge,
    Btn,
    Alert,
    LocalizedPipe,
    Tabs,
    Tab,
    Icon,
    TooltipDirective,
    CdkDropList,
    CdkDrag,
    CdkDragHandle,
    InterpretationRules,
    HasPermDirective,
  ],
  providers: [
    { provide: TEST_SECTIONS, useFactory: () => signal<TestSection[]>([]) },
    // Null until the editor has something to say, so a save that never opened
    // the tab leaves the rules exactly as they were.
    { provide: TEST_INTERPRETATIONS, useFactory: () => signal<TestInterpretationRule[] | null>(null) },
    { provide: TEST_PRESET_COMMENTS, useFactory: () => signal<string[] | null>(null) },
    provideFormStore<TestDefinitionRow | null, TestDefinitionRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          category: fb.control<ObjectId | null>(null, Validators.required),
          name: fb.control('', Validators.required),
          // Optional: omitted, the backend generates `TD-00001`. A code the
          // lab types (`CBC`) is kept verbatim and does not disturb the sequence.
          code: fb.control(''),
          // What the tube label prints (CBC, CR, FBS); empty prints the name.
          shortName: fb.control('', Validators.maxLength(16)),
          sampleType: fb.control<string>('blood', Validators.required),
          // The tubes it can be run from: tests drawn into one tube share a label.
          tubes: fb.control<TubeCode[]>([]),
          // `null` until somebody picks: an untouched test sends nothing, and
          // stays one the catalogue import may still fill.
          clinicalQuestions: fb.control<ClinicalQuestionKey[] | null>(null),
          sampleVolume: fb.control<number | null>(null),
          turnaroundTime: fb.control<number>(24),
          method: fb.group({
            ar: fb.control(''),
            en: fb.control(''),
          }),
          // What the analysis is and what it is for — catalogue information only.
          description: fb.group({
            ar: fb.control(''),
            en: fb.control(''),
          }),
          defaultPrice: fb.control<number>(0),
          // The tax it is billed under; null inherits the category's, then the lab's default.
          taxCode: fb.control<ObjectId | null>(null),
          order: fb.control<number>(0, Validators.min(0)),
          // Where result entry STARTS this analysis's note; the report prints
          // whatever the technician left saved on the result.
          reportComment: fb.control(''),
          // Its results take pictures (a urine sediment); off, entry offers no picker.
          acceptsImages: fb.control(false),
          // A culture and sensitivity: entered and printed as one.
          isCulture: fb.control(false),
          // A page of its own on the report. Null while the test never said: the
          // switch shows it off, and nothing is sent until somebody touches it —
          // a save made for another reason must not record "no" over a choice
          // the platform's catalogue would still fill in.
          fullPage: fb.control<boolean | null>(null),
          parameters: fb.array<FormGroup>([]),
        });
      },
      load: () => {
        const { value } = inject<TestModalData>(DIALOG_DATA);
        const sections = inject(TEST_SECTIONS);
        const rules = inject(TEST_INTERPRETATIONS);
        const notes = inject(TEST_PRESET_COMMENTS);
        return value === 'new'
          ? of(null)
          : inject(TestDefinitionsApi)
              .get(value)
              .pipe(
                tap((row) => {
                  sections.set(row?.sections ?? []);
                  rules.set(row?.interpretations ?? []);
                  notes.set(row?.presetComments ?? []);
                }),
              );
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              category: categoryId(row),
              name: row.name,
              code: row.code,
              shortName: row.shortName ?? '',
              sampleType: row.sampleType,
              tubes: row.tubes ?? [],
              clinicalQuestions: row.clinicalQuestions ?? null,
              sampleVolume: row.sampleVolume ?? null,
              turnaroundTime: row.turnaroundTime ?? 24,
              method: row.method ?? { ar: '', en: '' },
              description: { ar: row.description?.ar ?? '', en: row.description?.en ?? '' },
              defaultPrice: row.defaultPrice ?? 0,
              taxCode: row.taxCode ?? null,
              order: row.order ?? 0,
              reportComment: row.reportComment ?? '',
              acceptsImages: row.acceptsImages === true,
              isCulture: row.isCulture === true,
              fullPage: typeof row.fullPage === 'boolean' ? row.fullPage : null,
            }
          : {
              id: null,
              category: null,
              name: '',
              code: '',
              shortName: '',
              sampleType: 'blood',
              tubes: [],
              clinicalQuestions: null,
              sampleVolume: null,
              turnaroundTime: 24,
              method: { ar: '', en: '' },
              description: { ar: '', en: '' },
              defaultPrice: 0,
              taxCode: null,
              order: 0,
              reportComment: '',
              acceptsImages: false,
              isCulture: false,
              fullPage: null,
            },
      submit: (value) => {
        const v = value as {
          id: ObjectId | null;
          category: ObjectId;
          name: TestDefinitionPayload['name'];
          code: string;
          shortName: string;
          sampleType: TestDefinitionPayload['sampleType'];
          tubes: TubeCode[];
          clinicalQuestions: ClinicalQuestionKey[] | null;
          sampleVolume: number | null;
          turnaroundTime: number;
          method: { ar: string; en: string };
          description: { ar: string; en: string };
          defaultPrice: number;
          taxCode: ObjectId | null;
          order: number;
          reportComment: string;
          acceptsImages: boolean;
          isCulture: boolean;
          fullPage: boolean | null;
          parameters?: RowValue[];
        };
        const api = inject(TestDefinitionsApi);
        const body: TestDefinitionPayload = {
          category: v.category,
          name: v.name,
          ...(v.code ? { code: v.code } : {}),
          // Always sent: `''` clears it, and the label prints the name again.
          shortName: (v.shortName ?? '').trim(),
          sampleType: v.sampleType,
          tubes: v.tubes ?? [],
          ...(Array.isArray(v.clinicalQuestions) ? { clinicalQuestions: v.clinicalQuestions } : {}),
          sampleVolume: v.sampleVolume ?? null,
          turnaroundTime: v.turnaroundTime,
          method: v.method.ar || v.method.en ? v.method : null,
          // Always sent, both halves: `''` is how one is cleared (a null never reaches the API).
          description: { ar: v.description.ar.trim(), en: v.description.en.trim() },
          defaultPrice: v.defaultPrice,
          // Always sent: cleared, the test inherits its category's code again.
          // `''` is what clears — the API drops a null from the body as "not sent".
          taxCode: v.taxCode || '',
          order: Number(v.order) || 0,
          reportComment: v.reportComment?.trim() ?? '',
          acceptsImages: v.acceptsImages === true,
          isCulture: v.isCulture === true,
          ...(typeof v.fullPage === 'boolean' ? { fullPage: v.fullPage } : {}),
        };
        // Sent only once the editor has produced rules — otherwise a save from
        // another tab would clear the ones the analysis already has.
        const rules = inject(TEST_INTERPRETATIONS)();
        if (rules) body.interpretations = rules;
        const notes = inject(TEST_PRESET_COMMENTS)();
        if (notes) body.presetComments = notes.map((text) => text.trim()).filter(Boolean);
        // On create the sections and rows ride along, in the order shown: linked
        // rows by id, ones made from the test by code, each under its section.
        // On edit they were saved as they changed.
        if (!v.id) {
          const sections = inject(TEST_SECTIONS)();
          if (sections.length) body.sections = sections;
          body.parameters = (v.parameters ?? []).map((row, order) => {
            const facts = {
              order,
              required: row.required,
              visible: row.visible,
              printPrevious: row.printPrevious,
              showInEntry: row.showInEntry,
              showTrend: row.showTrend,
              ...(row.section ? { section: row.section } : {}),
            };
            return row.parameter
              ? { parameter: row.parameter, ...facts }
              : { ...row.inline!, ...facts };
          });
        }
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.tests.saved',
      embedded: true,
    }),
  ],
})
export class TestFormModal {
  protected readonly PERM = PERM;
  /** The tube vocabulary, for the picker. */
  protected readonly tubes = TUBES;
  protected readonly clinicalQuestions = CLINICAL_QUESTIONS;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    TestDefinitionRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<TestModalData>(DIALOG_DATA).value === 'new';

  protected readonly sampleTypes = SAMPLE_TYPES;

  private readonly api = inject(TestDefinitionsApi);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly modals = inject(ModalService);
  private readonly lang = inject(LangService);
  private readonly transloco = inject(TranslocoService);

  /**
   * The analysis's interpretation rules, as the editor edits them — built from
   * what the load brought back, and written back into the holder on every
   * change so the store's save sends what is on screen.
   */
  protected readonly interpretations = interpretationRulesArray(inject(NonNullableFormBuilder));

  /** The ready-made notes, one box each, as edited — written back into the holder on every change. */
  protected readonly presetComments = new FormArray<FormControl<string>>([]);

  /**
   * Bumped whenever the rows change. The parameters arrive on a request of
   * their own and fill a FormArray, which is not a signal and notifies nobody.
   */
  private readonly rowsVersion = signal(0);

  /**
   * The codes a condition may name: the parameters this analysis measures.
   *
   * A SIGNAL and not a method, and that is the whole point. The rules editor
   * renders inside a tab, so its `[codes]` binding lives in an embedded view
   * that is only re-evaluated when `sa-tabs` itself is checked — and the
   * parameters land on a second request, after the first render. Read as a
   * method it stayed whatever it was at that moment: an empty picker over a
   * rule that held a perfectly good code, until something unrelated happened to
   * refresh the tab. Read as a signal, the row that arrives marks the view that
   * read it.
   */
  protected readonly interpretationCodes = computed<{ code: string; name: string }[]>(() => {
    this.rowsVersion();
    return this.parameters.controls
      .map((row) => row.getRawValue() as RowValue)
      .map((row) => ({ code: row.code ?? '', name: row.name ?? '' }))
      .filter((option) => option.code);
  });

  /** A new, empty ready-made note to type. */
  protected addPresetComment(): void {
    this.presetComments.markAsDirty();
    this.presetComments.push(new FormControl('', { nonNullable: true }));
  }

  protected removePresetComment(index: number): void {
    this.presetComments.markAsDirty();
    this.presetComments.removeAt(index);
  }

  /** The parameter picked in the "link" picker, before it is linked. */
  protected readonly pick = new FormControl<ObjectId | null>(null);

  /** A translation key explaining why the last add was refused. */
  protected readonly attachError = signal<string | null>(null);

  // ----- sections state -----------------------------------------------------------

  /** The test's sections, in print order — shared with `submit` through the holder. */
  protected readonly sections = inject(TEST_SECTIONS);
  /** A section name being typed, before it is added. */
  protected readonly newSection = new FormControl('', { nonNullable: true });
  /** The section being renamed, and the name typed for it. */
  protected readonly renaming = signal<ObjectId | null>(null);
  protected readonly renameTo = new FormControl('', { nonNullable: true });
  /** A sections save in flight on an existing test. */
  protected readonly sectionsSaving = signal(false);
  /** Why the last section change was refused, in words. */
  protected readonly sectionError = signal<string | null>(null);

  protected get parameters(): FormArray<FormGroup> {
    return this.form.get('parameters') as FormArray<FormGroup>;
  }

  constructor() {
    // The rules arrive with the load; rebuilt here rather than patched, since
    // `patchValue` cannot grow a FormArray.
    const loaded = inject(TEST_INTERPRETATIONS);
    effect(() => {
      const rules = loaded();
      if (!rules || this.interpretations.dirty) return;
      this.interpretations.clear({ emitEvent: false });
      for (const rule of rules) {
        this.interpretations.push(interpretationRuleGroup(this.fb, rule), { emitEvent: false });
      }
    });
    this.interpretations.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => loaded.set(interpretationRulesPayload(this.interpretations)));

    // The ready-made notes the same way: rebuilt from the load, written back as typed.
    const notes = inject(TEST_PRESET_COMMENTS);
    effect(() => {
      const loadedNotes = notes();
      if (!loadedNotes || this.presetComments.dirty) return;
      this.presetComments.clear({ emitEvent: false });
      for (const text of loadedNotes) this.presetComments.push(new FormControl(text, { nonNullable: true }), { emitEvent: false });
    });
    this.presetComments.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      notes.set(this.presetComments.getRawValue());
      this.form.markAsDirty();
    });

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close());

    this.parameters.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.rowsVersion.update((version) => version + 1));

    const { value } = inject<TestModalData>(DIALOG_DATA);
    if (value !== 'new') this.reloadParameters(value);
  }

  private testId(): ObjectId | null {
    return (this.form.get('id')?.value as ObjectId | null) ?? null;
  }

  private reloadParameters(testId: ObjectId): void {
    this.api
      .parameters(testId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((columns) => this.setRows(columns));
  }

  private setRows(columns: TestParameter[]): void {
    this.parameters.clear();
    for (const column of [...columns].sort((a, b) => a.order - b.order)) {
      this.parameters.push(
        this.rowGroup({
          link: column._id,
          parameter: column.parameter ?? column._id,
          inline: null,
          name: column.name,
          code: column.code,
          unit: column.unit ?? '',
          inputType: column.inputType,
          isCalculated: column.isCalculated,
          required: column.required,
          visible: column.visible,
          printPrevious: column.printPrevious === true,
          showInEntry: column.showInEntry !== false,
          showTrend: column.showTrend === true,
          section: column.section ?? '',
        }),
      );
    }
    this.parameters.markAsPristine();
  }

  /** One linked parameter. Only `required`, `visible`, `printPrevious`, `showInEntry`, `showTrend` and `section` are editable here. */
  private rowGroup(seed: RowValue): FormGroup {
    const group = this.fb.group({
      link: this.fb.control<ObjectId | null>(seed.link),
      parameter: this.fb.control<ObjectId | null>(seed.parameter),
      inline: this.fb.control<QuickParameterPayload | null>(seed.inline),
      name: this.fb.control<string>(seed.name),
      code: this.fb.control(seed.code),
      unit: this.fb.control(seed.unit),
      inputType: this.fb.control<InputType | undefined>(seed.inputType),
      isCalculated: this.fb.control(Boolean(seed.isCalculated)),
      required: this.fb.control(seed.required),
      visible: this.fb.control(seed.visible),
      printPrevious: this.fb.control(seed.printPrevious),
      showInEntry: this.fb.control(seed.showInEntry),
      showTrend: this.fb.control(seed.showTrend),
      section: this.fb.control<string>(seed.section),
    });

    // `required` / `visible` save the moment they change on an existing test.
    // On a new test they simply ride along in the create.
    for (const field of ['required', 'visible', 'printPrevious', 'showInEntry', 'showTrend'] as const) {
      group
        .get(field)!
        .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((value) => {
          const link = group.get('link')?.value as ObjectId | null;
          if (!link || !this.testId()) {
            this.parameters.markAsDirty();
            return;
          }
          this.api.updateParameter(link, { [field]: Boolean(value) }).subscribe();
        });
    }

    // A column kept off the entry form cannot be required — the server ignores
    // `required` on it — so the switch is disabled rather than left to mislead.
    const syncRequired = (shown: boolean) => {
      const required = group.get('required')!;
      if (shown) required.enable({ emitEvent: false });
      else required.disable({ emitEvent: false });
    };
    syncRequired(seed.showInEntry);
    group
      .get('showInEntry')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((shown) => syncRequired(Boolean(shown)));

    // So does the section. A refusal reloads the rows, so the picker never
    // shows a section the server did not keep. Only a real change is sent: a
    // picker re-announcing the value it was given is not an edit.
    let lastSection = seed.section;
    group
      .get('section')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        if ((value ?? '') === (lastSection ?? '')) return;
        lastSection = value;
        const link = group.get('link')?.value as ObjectId | null;
        const testId = this.testId();
        if (!link || !testId) {
          this.parameters.markAsDirty();
          return;
        }
        this.api
          .updateParameter(link, { section: value || null })
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            error: (error: unknown) => {
              this.sectionError.set(this.messageOf(error));
              this.reloadParameters(testId);
            },
          });
      });

    return group;
  }

  protected row(index: number): RowValue {
    return this.parameters.at(index).getRawValue() as RowValue;
  }

  protected label(index: number): string {
    return this.row(index).name;
  }

  private rowValues(): RowValue[] {
    return this.parameters.controls.map((control) => control.getRawValue() as RowValue);
  }

  /** The shared duplicate rule: by id, or by code for a row not created yet. */
  private alreadyLinked(candidate: { id?: ObjectId | null; code?: string | null }): boolean {
    return isLinked(this.rowValues(), candidate, (row) => ({ id: row.parameter, code: row.code }));
  }

  // ----- sections -----------------------------------------------------------------

  protected addSection(): void {
    const name = this.newSection.value.trim();
    if (!name) return;
    if (sectionNameTaken(this.sections(), name)) {
      this.sectionError.set(this.transloco.translate('lis.tests.sections.nameTaken'));
      return;
    }
    this.commitSections([...this.sections(), { _id: newSectionId(), name }], () =>
      this.newSection.setValue(''),
    );
  }

  protected startRename(section: TestSection): void {
    this.sectionError.set(null);
    this.renameTo.setValue(section.name);
    this.renaming.set(section._id);
  }

  protected cancelRename(): void {
    this.renaming.set(null);
  }

  protected rename(section: TestSection): void {
    const name = this.renameTo.value.trim();
    if (!name || name === section.name) {
      this.renaming.set(null);
      return;
    }
    if (sectionNameTaken(this.sections(), name, section._id)) {
      this.sectionError.set(this.transloco.translate('lis.tests.sections.nameTaken'));
      return;
    }
    this.commitSections(
      this.sections().map((candidate) =>
        candidate._id === section._id ? { ...candidate, name } : candidate,
      ),
      () => this.renaming.set(null),
    );
  }

  /** The shared move rule: sections print in the order they are listed. */
  protected moveSection(index: number, delta: number): void {
    const moved = moveItem(this.sections(), index, delta);
    if (moved) this.commitSections(moved);
  }

  /** Dragged somewhere new. A drop onto its own place is not a change. */
  protected dropSection(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    this.moveSection(event.previousIndex, event.currentIndex - event.previousIndex);
  }

  /**
   * The arrow keys on a focused handle — the keyboard's way to do what a drag
   * does, since a mouse is the only thing that can drag.
   */
  protected moveSectionByKey(index: number, delta: -1 | 1, event: Event): void {
    // Or the modal itself scrolls under the press.
    event.preventDefault();
    if (this.sectionsSaving()) return;
    this.moveSection(index, delta);
  }

  /** Its parameters are ungrouped, not removed — the server does the same. */
  protected removeSection(section: TestSection): void {
    this.commitSections(
      this.sections().filter((candidate) => candidate._id !== section._id),
      () => {
        for (const control of this.parameters.controls) {
          if (control.get('section')?.value === section._id) {
            control.get('section')?.setValue('', { emitEvent: false });
          }
        }
      },
    );
  }

  /**
   * A new test keeps its sections here until the create sends them. An existing
   * test saves them now, and keeps the list the server answers with.
   */
  private commitSections(next: TestSection[], done?: () => void): void {
    this.sectionError.set(null);
    const testId = this.testId();
    if (!testId) {
      this.sections.set(next);
      done?.();
      return;
    }

    this.sectionsSaving.set(true);
    this.api
      .saveSections(testId, next)
      .pipe(
        finalize(() => this.sectionsSaving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (row) => {
          this.sections.set(row?.sections ?? next);
          done?.();
        },
        error: (error: unknown) => this.sectionError.set(this.messageOf(error)),
      });
  }

  private messageOf(error: unknown): string {
    return error instanceof ApiError ? error.message : this.transloco.translate('common.error');
  }

  // ----- link an existing parameter ---------------------------------------------

  protected attach(options: ParameterOption[]): void {
    const id = this.pick.value;
    if (!id) return;
    const option = options.find((candidate) => candidate._id === id);
    this.link({
      _id: id,
      name: option?.name ?? option?.label ?? '',
      code: option?.code ?? '',
      unit: option?.unit ?? '',
      inputType: option?.inputType,
    });
    this.pick.setValue(null);
  }

  /** Links a parameter row: on a new test it waits for the create, else it saves now. */
  private link(parameter: {
    _id: ObjectId;
    name: string;
    code: string;
    unit?: string | null;
    inputType?: InputType;
    isCalculated?: boolean;
  }): void {
    this.attachError.set(null);
    if (this.alreadyLinked({ id: parameter._id, code: parameter.code })) {
      this.attachError.set('lis.tests.alreadyAttached');
      return;
    }

    const testId = this.testId();
    if (!testId) {
      this.parameters.push(
        this.rowGroup({
          link: null,
          parameter: parameter._id,
          inline: null,
          name: parameter.name,
          code: parameter.code,
          unit: parameter.unit ?? '',
          inputType: parameter.inputType,
          isCalculated: Boolean(parameter.isCalculated),
          required: false,
          visible: true,
          printPrevious: false,
          showInEntry: true,
          showTrend: false,
          section: '',
        }),
      );
      this.parameters.markAsDirty();
      return;
    }

    this.api
      .addParameter(testId, { parameter: parameter._id, order: this.parameters.length })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.reloadParameters(testId),
        error: () => this.attachError.set('lis.tests.alreadyAttached'),
      });
  }

  // ----- a new parameter, linked when it is saved -------------------------------

  protected newParameter(): void {
    const ref = this.modals.open(LabParameterFormModal, { data: { value: 'new' } }, 'top');
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      const row = saved as LabParameterRow | undefined;
      if (!row?._id) return;
      this.link({
        _id: row._id,
        name: row.name,
        code: row.code,
        unit: row.unit,
        inputType: row.inputType,
        isCalculated: Boolean(row.calculation?.formula),
      });
    });
  }

  /** Opens the PARAMETER itself — its form shows every test the edit reaches. */
  protected editParameter(index: number): void {
    const { parameter } = this.row(index);
    if (!parameter) return;
    const ref = this.modals.open(LabParameterFormModal, { data: { value: parameter } }, 'top');
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      const row = saved as LabParameterRow | undefined;
      if (!row?._id) return;
      const testId = this.testId();
      if (testId) {
        this.reloadParameters(testId);
        return;
      }
      this.parameters.at(index).patchValue(
        { name: row.name, code: row.code, unit: row.unit ?? '', inputType: row.inputType },
        { emitEvent: false },
      );
    });
  }

  // ----- create from this test --------------------------------------------------

  /** What the test still needs before a parameter can be made from it. */
  protected quickBlocker(): QuickParameterBlocker | null {
    const { code, name } = this.form.getRawValue() as { code: string; name: string };
    return quickParameterBlocker({ code, name });
  }

  /**
   * A parameter named after the test, taking its code — the shared rule. The
   * server links an existing parameter with that code untouched, or creates it.
   */
  protected quickCreate(): void {
    const { code, name } = this.form.getRawValue() as { code: string; name: string };
    const payload = parameterFromTest({ code, name });
    if (!payload) return;

    this.attachError.set(null);
    if (this.alreadyLinked({ code: payload.code })) {
      this.attachError.set('lis.tests.alreadyAttached');
      return;
    }

    const testId = this.testId();
    if (!testId) {
      this.parameters.push(
        this.rowGroup({
          link: null,
          parameter: null,
          inline: payload,
          name: payload.name,
          code: payload.code,
          unit: '',
          inputType: 'number',
          isCalculated: false,
          required: true,
          visible: true,
          printPrevious: false,
          showInEntry: true,
          showTrend: false,
          section: '',
        }),
      );
      this.parameters.markAsDirty();
      return;
    }

    this.api
      .addParameter(testId, { ...payload, order: this.parameters.length, required: true })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.reloadParameters(testId),
        error: () => this.attachError.set('lis.tests.alreadyAttached'),
      });
  }

  // ----- order, removal, reference values ---------------------------------------

  /** Takes it off this analysis. The parameter itself stays in the catalogue. */
  protected detach(index: number): void {
    const { link } = this.row(index);
    if (link && this.testId()) {
      this.api
        .removeParameter(link)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.parameters.removeAt(index));
      return;
    }
    this.parameters.removeAt(index);
    this.parameters.markAsDirty();
  }

  /** Dragged somewhere new. A drop onto its own place is not a change. */
  protected dropParameter(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    this.move(event.previousIndex, event.currentIndex - event.previousIndex);
  }

  /** The arrow keys on a focused handle, for whoever is not using a mouse. */
  protected moveByKey(index: number, delta: -1 | 1, event: Event): void {
    event.preventDefault();
    this.move(index, delta);
  }

  /** The shared move rule; one save for the whole new order on an existing test. */
  protected move(index: number, delta: number): void {
    const reordered = moveItem(this.parameters.controls, index, delta);
    if (!reordered) return;

    // Same control instances in a new order, so their subscriptions survive.
    this.parameters.clear({ emitEvent: false });
    for (const control of reordered) this.parameters.push(control, { emitEvent: false });

    const testId = this.testId();
    if (!testId) {
      this.parameters.markAsDirty();
      return;
    }
    const order = this.rowValues()
      .map((row) => row.link)
      .filter((link): link is ObjectId => Boolean(link));
    this.api
      .reorderParameters(testId, order)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((columns) => this.setRows(columns));
  }

  /** The PARAMETER's reference values, shared by every test that measures it. */
  protected openReferences(index: number): void {
    const row = this.row(index);
    if (!row.parameter) return;
    this.modals.open(
      ParameterReferencesModal,
      {
        data: {
          parameterId: row.parameter,
          parameterLabel: `${this.label(index)} · ${row.code}`,
          unit: row.unit || null,
        } satisfies ParameterReferencesData,
      },
      'top',
    );
  }
}
