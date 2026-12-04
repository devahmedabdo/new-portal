import { CataloguePlatformTaken, ClinicalQuestionKey, TubeCode } from '@lab-shared/catalogue';

import type { TestSection } from '@lab-shared/catalogue';

import type { TestInterpretationRule } from '@lab-shared/reports';

import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/admin.models';

export type { TestSection };

/**
 * The platform catalogue template — the tests the platform ships.
 *
 * The rule that governs every screen built on this: **nothing here is shared at
 * read time.** A laboratory COPIES the template into its own catalogue, once at
 * provisioning and again whenever it wants what the template has gained since.
 * What a lab imports is its own outright — it can rename it, reprice it, retire
 * it, narrow its intervals — and editing a template row never touches a lab that
 * already imported it.
 *
 * Two consequences worth keeping in mind while editing:
 *
 *  - Fixing a mistake in the template does NOT fix it in the labs that already
 *    took the row. Re-importing is additive; it never reverts an edit.
 *  - `code` is REQUIRED on every template entity and is never auto-generated —
 *    unlike the tenant side, where a blank code becomes `TD-00001`. It is the
 *    template's stable identity across environments and the join key the
 *    shipped data files use.
 *
 * How an imported test prints travels with it: `order` on categories and tests,
 * and a test's `sections` with each link's `section`.
 */

// ----- enums ------------------------------------------------------------------

export type SampleType = 'blood' | 'urine' | 'stool' | 'culture' | 'swab' | 'other';

export const SAMPLE_TYPES: SampleType[] = [
  'blood',
  'urine',
  'stool',
  'culture',
  'swab',
  'other',
];

export type ValueType = 'numeric' | 'text' | 'boolean' | 'ratio';

export const VALUE_TYPES: ValueType[] = ['numeric', 'text', 'boolean', 'ratio'];

export type AgeUnit = 'day' | 'month' | 'year';

export const AGE_UNITS: AgeUnit[] = ['day', 'month', 'year'];

/** `any` — or omitting the field — means the condition does not constrain gender. */
export type ReferenceGender = 'male' | 'female' | 'any';

export const REFERENCE_GENDERS: ReferenceGender[] = ['male', 'female', 'any'];

export type MenopausalStatus = 'premenopausal' | 'perimenopausal' | 'postmenopausal';

export const MENOPAUSAL_STATUSES: MenopausalStatus[] = [
  'premenopausal',
  'perimenopausal',
  'postmenopausal',
];

/** Sample context, never a permanent patient property. */
export type CyclePhase = 'menstrual' | 'follicular' | 'ovulatory' | 'luteal';

export const CYCLE_PHASES: CyclePhase[] = ['menstrual', 'follicular', 'ovulatory', 'luteal'];

// ----- categories --------------------------------------------------------------

export interface TemplateCategoryRow extends SoftDeletable {
  /** One name — categories, analyses and parameters carry no language pair. */
  name: string;
  /** Required and uppercase — never generated. */
  code: string;
  /** Print position on a report, lowest first; copied to a lab on import. */
  order?: number;
  isActive?: boolean;
}

export interface TemplateCategoryPayload {
  name: string;
  code: string;
  order?: number;
  isActive?: boolean;
}

// ----- reference profiles -------------------------------------------------------

export interface AgeCondition {
  from?: number | null;
  to?: number | null;
  unit: AgeUnit;
}

/**
 * When this profile applies.
 *
 * Every condition left unset widens the profile: a profile with no conditions at
 * all is the fallback that matches any patient. The most SPECIFIC matching
 * profile wins at result time, so an empty profile is a safety net rather than
 * something that overrides the tuned ones.
 */
export interface ReferenceConditions {
  gender?: ReferenceGender;
  age?: AgeCondition | null;
  pregnant?: boolean;
  trimester?: number | null;
  menopausalStatus?: MenopausalStatus;
  cyclePhase?: CyclePhase;
}

export interface TemplateProfileRow extends SoftDeletable {
  name: LocalizedText;
  code: string;
  conditions: ReferenceConditions;
  description?: string;
  isActive?: boolean;
}

export interface TemplateProfilePayload {
  name: LocalizedText;
  code: string;
  conditions?: ReferenceConditions;
  description?: string;
  isActive?: boolean;
}

// ----- master parameters ----------------------------------------------------------

/**
 * How a value is TYPED, at the domain level — never a component name.
 *
 * The server stores `select`; a screen decides that `select` is an `<sa-select>`.
 * Storing a component name would tie every laboratory's data to one UI toolkit.
 */
/** `combo` — text with suggestions: the options offered as it is typed, any text kept. */
export type InputType = 'number' | 'text' | 'textarea' | 'select' | 'radio' | 'boolean' | 'combo';

export const INPUT_TYPES: InputType[] = ['number', 'text', 'textarea', 'select', 'radio', 'boolean', 'combo'];

export type ResultFlag =
  | 'normal'
  | 'low'
  | 'high'
  | 'critical_low'
  | 'critical_high'
  | 'positive'
  | 'negative';

export const RESULT_FLAGS: ResultFlag[] = [
  'normal',
  'low',
  'high',
  'critical_low',
  'critical_high',
  'positive',
  'negative',
];

/** A derived value — `(HCT / RBC) * 10` — naming other parameters by CODE. */
export interface TemplateCalculation {
  formula: string;
  /** Derived server-side from the formula. Read-only; never sent. */
  dependsOn?: string[];
  precision?: number | null;
}

/** What a qualitative answer means. Numeric flags come from the intervals. */
export interface TemplateInterpretationRule {
  when: string;
  flag: ResultFlag;
  comment?: LocalizedText | null;
}

/**
 * One measurable thing, defined ONCE for the whole platform
 * (`/catalogue-templates/parameters`).
 *
 * Haemoglobin lives here with its unit, how it is entered, its pick-list, its
 * formula and its reference intervals; CBC and the anaemia profile both LINK to
 * it. A laboratory's import copies it into that lab's own parameter catalogue.
 */
export interface TemplateMasterParameterRow {
  _id: ObjectId;
  name: string;
  /** Platform-unique. Formulas and the import both key on it. */
  code: string;
  /**
   * What a REPORT prints in place of the name — `PLT`. Kept exactly as typed,
   * not unique, and not the code: the code is an identifier that formulas and
   * imports read, this is the abbreviation a laboratory's doctors expect on
   * paper. Copied to the laboratory on import.
   */
  reportKey?: string | null;
  unit?: string;
  valueType: ValueType;
  inputType: InputType;
  decimals?: number | null;
  /**
   * ENTRY bounds — what an analyser can physically produce, for catching a
   * typing slip. NOT the reference interval: an abnormal result always saves.
   */
  entryMin?: number | null;
  entryMax?: number | null;
  /** The pick-list, for `select` / `radio`. */
  options: string[];
  /**
   * What a NEW result starts at — `Yellow` for a urine colour. Copied to the
   * laboratory on import; the server holds it to the list and the bounds.
   */
  defaultValue?: string | null;
  references: TemplateReference[];
  calculation?: TemplateCalculation | null;
  interpretation: TemplateInterpretationRule[];
  isActive?: boolean;
  /** Set by the catalogue migration where somebody qualified has to decide. */
  needsReview?: boolean;
  reviewNote?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface TemplateMasterParameterPayload {
  name: string;
  code: string;
  /** `''` clears it, and the name prints again. */
  reportKey?: string;
  unit?: string;
  valueType: ValueType;
  inputType?: InputType;
  decimals?: number | null;
  entryMin?: number | null;
  entryMax?: number | null;
  options?: string[];
  /** `''` clears it. */
  defaultValue?: string;
  references?: TemplateReference[];
  /** `null` is not sent: omit the key to leave a parameter measured. */
  calculation?: { formula: string; precision?: number | null };
  interpretation?: TemplateInterpretationRule[];
  isActive?: boolean;
  needsReview?: boolean;
  reviewNote?: string;
}

/** `GET /catalogue-templates/parameters/:id/usage` — which analyses link it. */
export interface TemplateParameterUsage {
  parameter: { _id: ObjectId; code: string; name: string };
  tests: {
    link: ObjectId;
    test: ObjectId | { _id: ObjectId; name?: string; code?: string };
    order: number;
  }[];
  total: number;
}

/**
 * One column of one template analysis, as `GET …/tests/:id/parameters` returns
 * it: the link's own facts with the master definition composed in. `_id` is
 * the LINK; `parameter` is the master behind it.
 */
export interface TemplateTestParameterRow {
  _id: ObjectId;
  parameter: ObjectId;
  order: number;
  /** The `_id` of the test section it prints under; null when ungrouped. */
  section?: ObjectId | null;
  /** STORED, not effective: a column off entry reports its kept value — see `showInEntry`. */
  required: boolean;
  visible: boolean;
  /**
   * The three display switches, as the laboratory's `TestParameter` has them and
   * copied on import. Optional because an admin API older than them sends none:
   * read them as `showInEntry !== false`, `printPrevious === true`,
   * `showTrend === true`.
   */
  showInEntry?: boolean;
  printPrevious?: boolean;
  showTrend?: boolean;
  label?: string | null;
  name: string;
  code: string;
  /**
   * The master's report key — what a report prints in place of the name.
   * ABSENT when the link carries a `label`: that analysis named the column
   * itself, so its name is what prints.
   */
  reportKey?: string | null;
  unit?: string;
  valueType: ValueType;
  inputType?: InputType;
  options?: string[];
  references?: TemplateReference[];
  calculation?: TemplateCalculation | null;
  needsReview?: boolean;
}

/** Attaching a master parameter to an analysis — the link, and only the link. */
export interface TemplateTestParameterLink {
  parameter: ObjectId;
  order?: number;
  required?: boolean;
  visible?: boolean;
  /** Left out, each keeps what the link has — unlike `required` and `visible`, which the API replaces. */
  showInEntry?: boolean;
  printPrevious?: boolean;
  showTrend?: boolean;
  label?: string | null;
  /**
   * One of the test's sections by `_id`, or null to ungroup. Left out, the link
   * keeps the section it has — so toggling `required` never ungroups it.
   */
  section?: ObjectId | null;
}

/** The switches a link row flips one at a time. */
export type TemplateLinkFlag = 'required' | 'visible' | 'showInEntry' | 'printPrevious' | 'showTrend';

// ----- tests and their parameters -----------------------------------------------

/**
 * One reference interval on a template parameter.
 *
 * `isValidated` is deliberately absent from the write shape: a template interval
 * is by definition not validated against any particular laboratory's analyser
 * and method, so the flag is not the platform operator's to set. It arrives in a
 * lab as `false`, and only that lab can clear it — which is what CAP / ISO 15189
 * require.
 */
export interface TemplateReference {
  profile: ObjectId;
  normalFrom?: number | null;
  normalTo?: number | null;
  criticalLow?: number | null;
  criticalHigh?: number | null;
  /** For text results: the values considered NORMAL. */
  textOptions?: string[];
  displayText?: string;
}

export interface TemplateParameter {
  name: string;
  code: string;
  unit?: string;
  valueType: ValueType;
  order?: number;
  /**
   * The allowed values for ENTRY when a result is chosen rather than measured.
   *
   * Not the same as a reference's `textOptions`, which is the set considered
   * normal: `+++` is a legal entry AND an abnormal result. Never infer normality
   * from this list.
   */
  listValues?: string[];
  references?: TemplateReference[];
  section?: ObjectId | null;
}

export interface TemplateTestRow extends SoftDeletable {
  category: ObjectId | { _id: ObjectId; name?: string; code?: string };
  name: string;
  code: string;
  /** What a laboratory's tube label prints — CBC, CR, FBS; copied on import, and filled into a lab's copy that has none. */
  shortName?: string;
  sampleType: SampleType;
  /**
   * The tubes it can be RUN FROM; copied to a laboratory on import.
   * `sampleType` is a six-value enum for grouping and cannot tell a
   * phlebotomist which tube to draw; these can.
   */
  tubes?: TubeCode[];
  sampleVolume?: number;
  /** Hours. */
  turnaroundTime?: number;
  method?: LocalizedText;
  /** What the analysis is and what it is for; copied to a laboratory on import. */
  description?: LocalizedText;
  defaultPrice?: number;
  /** Print position within its category, lowest first; copied on import. */
  order?: number;
  /** The headings its parameters print under, in order; copied on import, ids and all. */
  sections?: TestSection[];
  /**
   * Where result entry starts this test's note at an importing laboratory —
   * TSH's paragraph on what moves a TSH level. Copied on import; the laboratory
   * edits its own copy afterwards.
   */
  reportComment?: string;
  /** Its results take pictures (a urine sediment); copied to a laboratory on import. */
  acceptsImages?: boolean;
  /** A culture and sensitivity (a urine culture); copied to a laboratory on import. */
  isCulture?: boolean;
  /**
   * Printed on a page of its own (a blood count, a urine analysis). Copied to a
   * laboratory on import, and given to its existing copy that never decided.
   */
  fullPage?: boolean;
  /**
   * What the analysis says of its own numbers — the patterns a blood count is
   * read for. Copied to a laboratory on import, and evaluated there when a
   * result is verified.
   */
  interpretations?: TestInterpretationRule[];
  /** What a laboratory's reception asks when the test is ordered, by key; copied on import. */
  clinicalQuestions?: ClinicalQuestionKey[];
  isActive?: boolean;
  parameters?: TemplateParameter[];
}

export interface TemplateTestPayload {
  category: ObjectId;
  name: string;
  code: string;
  /** What a laboratory's tube label prints (CBC, CR, FBS); `''` clears it. */
  shortName?: string;
  sampleType: SampleType;
  tubes?: TubeCode[];
  sampleVolume?: number;
  turnaroundTime?: number;
  method?: LocalizedText;
  /** Both halves; `''` clears one. */
  description?: LocalizedText;
  defaultPrice?: number;
  order?: number;
  /**
   * Sent whole, ids kept. On a create the ids are minted client-side
   * (`newSectionId`) so the parameters can name them in the same call.
   */
  sections?: TestSection[];
  /** Where result entry starts this test's note at an importing lab; '' clears it. */
  reportComment?: string;
  /** Its results take pictures (a urine sediment); copied to a laboratory on import. */
  acceptsImages?: boolean;
  /** A culture and sensitivity (a urine culture); copied to a laboratory on import. */
  isCulture?: boolean;
  /**
   * Printed on a page of its own (a blood count, a urine analysis). Copied to a
   * laboratory on import, and given to its existing copy that never decided.
   */
  fullPage?: boolean;
  /**
   * What the analysis says of its own numbers — the patterns a blood count is
   * read for. Copied to a laboratory on import, and evaluated there when a
   * result is verified.
   */
  interpretations?: TestInterpretationRule[];
  /** The clinical questions it asks, by key — sent whole; `[]` asks none. */
  clinicalQuestions?: ClinicalQuestionKey[];
  isActive?: boolean;
  /**
   * Created with the test, in the same call. Rejected by `PATCH`.
   *
   * A linked master by id, or a parameter made from the test by code
   * (`parameterFromTest` in `@lab-shared/catalogue`) — which the server
   * resolves by code: the master that already has it is linked untouched.
   */
  parameters?: (TemplateParameter | TemplateTestParameterLink | TemplateInlineParameter)[];
}

/** `PATCH /catalogue-templates/tests/:id` — everything except the parameters. */
export type TemplateTestUpdatePayload = Partial<Omit<TemplateTestPayload, 'parameters'>>;

// ----- pushing the template into a lab -------------------------------------------

/** One discipline, annotated with how much of it a given lab already holds. */
export interface CatalogueAvailableCategory {
  _id: ObjectId;
  code: string;
  name: string;
  /** Template tests in this category. */
  tests: number;
  /** How many of them the lab already has. */
  imported: number;
}

export interface CatalogueAvailableTest {
  _id: ObjectId;
  code: string;
  name: string;
  category: ObjectId;
  sampleType: SampleType;
  defaultPrice?: number;
  imported: boolean;
}

/** `GET /tenants/:id/catalogue` — the template, annotated for one lab. */
export interface CatalogueStatus {
  categories: CatalogueAvailableCategory[];
  tests: CatalogueAvailableTest[];
  totals: { tests: number; imported: number };
}

/**
 * `POST /tenants/:id/catalogue/import` — takes exactly ONE of `all`,
 * `categories` or `tests`. An empty body is rejected.
 *
 * Category is the usual choice: a lab picks disciplines, not 180 individual ids.
 */
export interface CatalogueImportPayload {
  all?: boolean;
  categories?: ObjectId[];
  tests?: ObjectId[];
  /** Default true — adds the imported tests to the lab's default price list. */
  addToPriceList?: boolean;
}

export interface ImportCount {
  created: number;
  /** What the lab already had. The import NEVER overwrites. */
  skipped: number;
}

/** What an import wrote. `skipped` is simply what was already there. */
export interface CatalogueImportSummary {
  profiles: ImportCount;
  categories: ImportCount;
  tests: ImportCount;
  /** The reusable parameter definitions — one per analyte. */
  parameters: ImportCount;
  /** The analysis-to-parameter rows written for the imported tests. */
  links?: ImportCount;
  /** How many tests were added to the default price list. */
  priced: number;
  /**
   * Lab copies whose platform master has changed since they were imported.
   * Reported, never applied: the lab owns — and may have validated — its copy.
   */
  outdated?: number;
  /** Lab copies whose platform master has since been retired. Never removed. */
  deprecated?: number;
  /** What taking the platform's version rewrote (`takePlatform`) — present only when asked for. */
  platform?: CataloguePlatformTaken;
}

/** Reads a category reference whether the API populated it or not. */
export function categoryOf(
  value: TemplateTestRow['category'] | null | undefined,
): { _id: ObjectId; name?: string; code?: string } | null {
  if (!value) return null;
  return typeof value === 'string' ? { _id: value } : value;
}

/**
 * How much of the template a lab is still missing.
 *
 * A re-export, not a second implementation: the dashboard's import screen asks
 * the same question, and the answer lives once in `@lab-shared/catalogue`.
 */
export { outstandingTests as outstanding } from '@lab-shared/catalogue';

/**
 * A parameter sent by CODE when a test is created — "create a parameter from
 * this test". The server links the master that already has the code, untouched,
 * or creates it.
 */
export interface TemplateInlineParameter {
  code: string;
  name: string;
  unit?: string;
  valueType?: ValueType;
  order?: number;
  required?: boolean;
  visible?: boolean;
  section?: ObjectId | null;
}
