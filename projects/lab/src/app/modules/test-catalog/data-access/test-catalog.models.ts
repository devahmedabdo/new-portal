import type { TestSection } from '@lab-shared/catalogue';
import { ClinicalQuestionKey, TubeCode } from '@lab-shared/catalogue';

import type { TestInterpretationRule } from '@lab-shared/reports';

import type {
  InputType,
  InterpretationRule,
  ParameterCalculation,
  ReferenceRange,
  TestParameter,
} from '@lab-shared/models';

import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/lis.models';
import { SampleType, ValueType } from '../../../core/models/lis.enums';
// One interval shape for the whole app: the reference-profiles screen writes
// them, the parameter carries them, and a second declaration here would be
// free to drift from the first.
import { ParameterReference } from '../../reference-profiles/data-access/reference-profiles.models';

export type { ParameterReference, TestSection };

/*
 * An analysis's parameter as the result sheet and the portal read it — its
 * input types, calculation, interpretation rules and legacy ranges — is
 * declared once in `@lab-shared/models`, and re-exported here.
 */
export {
  INPUT_TYPES,
  type InputType,
  type InterpretationRule,
  type ParameterCalculation,
  type ReferenceRange,
  type TestParameter,
} from '@lab-shared/models';

/**
 * The test catalogue (API guide sections 5.2 and 5.3): categories, test
 * definitions, and the parameters inside a definition.
 *
 * A test definition is the catalogue entry ("CBC"); its parameters are the
 * individual measurements (HGB, WBC), and each parameter's reference ranges
 * are what flag a result as low / high / critical downstream.
 *
 * How a visit report is laid out comes from here too: categories print by their
 * `order`, tests within a category by theirs, and a test's parameters group
 * under its `sections`.
 */

// ----- categories -------------------------------------------------------------

export interface TestCategoryRow extends SoftDeletable {
  /** One name — categories, analyses and parameters carry no language pair. */
  name: string;
  /** Uppercased server-side. */
  code: string;
  /** Print position on a report, lowest first. The list is sorted by it, then by name. */
  order?: number;
  /**
   * The category this one sits under — Chemistry over Liver function; null at
   * the top. One level only. The report prints a table per top-level category
   * with a heading inside it for each child.
   */
  parent?: ObjectId | TestCategoryRow | null;
  /**
   * The tax its tests are billed under when a test names none (6.6); null
   * falls through to the parent category, then the lab's default.
   */
  taxCode?: ObjectId | null;
}

export interface TestCategoryPayload {
  name: string;
  /** The category it sits under; null puts it back at the top. */
  parent?: ObjectId | null;
  /** An ACTIVE code of this lab, or `''` to inherit (a null is dropped by the API as "not sent"). */
  taxCode?: ObjectId | '';
  /** Omit to let the backend generate `TC-00001`. */
  code?: string;
  order?: number;
}

// ----- parameters -------------------------------------------------------------

/**
 * A REUSABLE parameter: one definition per measurable thing, shared by every
 * analysis that measures it (`GET /lab-parameters`).
 *
 * Haemoglobin is defined once — unit, decimals, how it is entered, and its
 * reference intervals — and CBC, an anaemia profile and a pregnancy profile all
 * point at it. Editing it here corrects every analysis that reports it.
 */
export interface LabParameterRow extends SoftDeletable {
  name: string;
  code: string;
  /**
   * Printed on a report instead of the name — `WBCs`. Empty prints the name.
   * Not the code: that one is uppercase, unique, and what formulas read.
   */
  reportKey?: string | null;
  unit?: string | null;
  valueType: ValueType;
  inputType: InputType;
  decimals?: number | null;
  /**
   * ENTRY bounds — what the analyser can physically produce, for catching a
   * typed 1750 where 17.50 was meant. NOT the reference interval: a result
   * outside the normal range is exactly what a laboratory exists to report.
   */
  entryMin?: number | null;
  entryMax?: number | null;
  options: string[];
  /**
   * What a NEW result starts at — `Yellow` for a urine colour. Absent or `''`
   * means none; the server holds it to the list and the entry bounds.
   */
  defaultValue?: string | null;
  references: ParameterReference[];
  calculation?: ParameterCalculation | null;
  interpretation: InterpretationRule[];
  isActive: boolean;
  /** Flagged by the catalogue migration where a human has to decide. */
  needsReview?: boolean;
  reviewNote?: string | null;
}

export interface LabParameterPayload {
  name: string;
  code: string;
  /** `''` clears it. Kept as typed — never uppercased. */
  reportKey?: string;
  unit?: string | null;
  valueType: ValueType;
  inputType?: InputType;
  decimals?: number | null;
  entryMin?: number | null;
  entryMax?: number | null;
  options?: string[];
  /** `''` clears it. */
  defaultValue?: string;
  references?: ParameterReference[];
  calculation?: { formula: string; precision?: number | null } | null;
  interpretation?: InterpretationRule[];
  isActive?: boolean;
}

/** Which analyses measure one parameter (`GET /lab-parameters/:id/usage`). */
export interface LabParameterUsage {
  parameter: { _id: ObjectId; code: string; name: string };
  tests: {
    link: ObjectId;
    test: TestDefinitionRow | ObjectId;
    order: number;
    required: boolean;
    visible: boolean;
  }[];
  total: number;
}

/**
 * Adding a column to an analysis. Send `parameter` — the reusable definition —
 * plus the facts that are true only of this analysis using it.
 */
export interface TestParameterPayload {
  parameter: ObjectId;
  order?: number;
  required?: boolean;
  visible?: boolean;
  printPrevious?: boolean;
  showInEntry?: boolean;
  showTrend?: boolean;
  /** What THIS analysis calls it, when that differs from the parameter. */
  label?: string | null;
  /** One of the test's sections by `_id`; null ungroups it. Anything else is a 422. */
  section?: ObjectId | null;
}

// ----- definitions ------------------------------------------------------------

export interface TestDefinitionRow extends SoftDeletable {
  category: ObjectId | TestCategoryRow;
  name: string;
  code: string;
  /**
   * What a tube label prints in place of the name — CBC, CR, FBS. Absent or
   * empty prints the name; the platform's catalogue import fills an empty one.
   */
  shortName?: string;
  sampleType: SampleType;
  /**
   * The tubes it can be RUN FROM. Tests drawn into one tube share a label, and
   * a test that names several shares whichever tube its visit already draws.
   */
  tubes?: TubeCode[];
  sampleVolume?: number | null;
  /** Hours. */
  turnaroundTime: number;
  method?: LocalizedText | null;
  /** What the analysis is and what it is for — catalogue information only. */
  description?: LocalizedText | null;
  defaultPrice: number;
  /**
   * The tax it is billed under (6.6). Null inherits: its category, the parent
   * category, then the lab's default — the first ACTIVE code wins.
   */
  taxCode?: ObjectId | null;
  /** Print position within its category on a report, lowest first; ties by name. */
  order?: number;
  /** The headings its parameters group under on a report, in print order. */
  sections?: TestSection[];
  /**
   * Where result entry STARTS this analysis's note — TSH's paragraph on what
   * moves a TSH level. The report prints the note saved with the result, so
   * editing this leaves reports already issued as they were.
   */
  reportComment?: string;
  /**
   * READY-MADE notes result entry offers beside the note, each put in with a
   * click ("No sperms could be detected."). Nothing prints from here.
   */
  presetComments?: string[];
  /**
   * Its results take PICTURES — a urine sediment, a gel — printed under it on
   * the report. Off (a fasting sugar), result entry offers no picker and the
   * server refuses an upload.
   */
  acceptsImages?: boolean;
  /**
   * A CULTURE: its result is a growth, the organisms grown and their
   * sensitivities, entered on a form of its own and printed as an antibiogram.
   */
  isCulture?: boolean;
  /**
   * Printed on a page of its own — a blood count, a urine analysis. ABSENT is
   * "not decided", which the platform's catalogue import may fill; `false` is
   * the laboratory deciding.
   */
  fullPage?: boolean;
  /**
   * What the analysis says of its own numbers — the patterns a blood count is
   * read for. Evaluated when a result is verified and stored on it.
   */
  interpretations?: TestInterpretationRule[];
  /**
   * The clinical questions it asks at reception, by key. ABSENT means nobody
   * has decided, which the catalogue import may fill; `[]` means it asks none.
   */
  clinicalQuestions?: ClinicalQuestionKey[];
  parameters?: TestParameter[];
}

export interface TestDefinitionPayload {
  category: ObjectId;
  name: string;
  /** Omit to let the backend generate `TD-00001`; a typed one is kept verbatim. */
  code?: string;
  /** The tube label's abbreviation, at most 16 characters; `''` clears it. */
  shortName?: string;
  sampleType: SampleType;
  /** An empty array clears them. */
  tubes?: TubeCode[];
  sampleVolume?: number | null;
  turnaroundTime?: number;
  method?: LocalizedText | null;
  /** Both halves, `''` clearing one. */
  description?: { ar: string; en: string };
  defaultPrice?: number;
  /** An ACTIVE code of this lab, or `''` to inherit (a null is dropped by the API as "not sent"). */
  taxCode?: ObjectId | '';
  order?: number;
  /**
   * Sent whole, ids kept. On a create the ids are minted client-side
   * (`newSectionId`) so the parameters below can name them; an existing test
   * saves its sections through `TestDefinitionsApi.saveSections`.
   */
  sections?: TestSection[];
  /** Where result entry starts this analysis's note; '' clears it. */
  reportComment?: string;
  /** The ready-made notes, in order. Sent whole: an empty array clears them. */
  presetComments?: string[];
  /** Its results take pictures; stored false when left out. */
  acceptsImages?: boolean;
  /** A culture and sensitivity; stored false when left out. */
  isCulture?: boolean;
  /** A page of its own. Left out, it stays undecided (the platform's import may fill it). */
  fullPage?: boolean;
  /**
   * What the analysis says of its own numbers — the patterns a blood count is
   * read for. Sent whole: an empty array clears them.
   */
  interpretations?: TestInterpretationRule[];
  /**
   * The clinical questions it asks, by key. Left out, nothing is decided; `[]`
   * decides it asks none, and the catalogue import never fills over that.
   */
  clinicalQuestions?: ClinicalQuestionKey[];
  /**
   * Parameters linked at creation: an existing one by id, or one made from the
   * test by code (`TestParameterInlinePayload`), which the server resolves —
   * linking the parameter that already has that code, creating it otherwise.
   */
  parameters?: (TestParameterPayload | TestParameterInlinePayload)[];
}

/**
 * A parameter sent by CODE rather than by id — "create a parameter from this
 * test" (`parameterFromTest` in `@lab-shared/catalogue`). The server links
 * the existing parameter with that code untouched, or creates it.
 */
export interface TestParameterInlinePayload {
  code: string;
  name: string;
  unit?: string | null;
  valueType?: ValueType;
  order?: number;
  required?: boolean;
  visible?: boolean;
  section?: ObjectId | null;
}

// ----- price lists (section 5.4) ----------------------------------------------

/**
 * One test's price on a list, as the server STORES and RETURNS it.
 *
 * The field is `test`, not `testId`. The write payload says `testId`
 * (`PriceListItemPayload`), and this type used to borrow that name — so every
 * item read `testId` as undefined, `undefined.name` threw while the prices tab
 * rendered, and the tab would not open at all on a list with a single price.
 *
 * Populated with the test's `name` and `code` by `GET /price-lists/:id` and by
 * the replies to an item write; `null` if the test has since been deleted.
 */
export interface PriceListItem {
  test: ObjectId | Pick<TestDefinitionRow, '_id' | 'name' | 'code'> | null;
  price: number;
  isActive?: boolean;
}

export interface PriceListRow extends SoftDeletable {
  name: LocalizedText;
  type: 'standard' | 'corporate' | 'insurance';
  isDefault: boolean;
  items?: PriceListItem[];
}

export interface PriceListPayload {
  name: LocalizedText;
  type: 'standard' | 'corporate' | 'insurance';
  isDefault?: boolean;
}

/** `PATCH /price-lists/:id/items` upserts one test's price. */
export interface PriceListItemPayload {
  testId: ObjectId;
  price: number;
  /**
   * Whether this list prices the test at all — `false` is what the screen calls
   * HIDDEN: the price is kept, and a visit falls back to the test's own price.
   * LEAVE IT OUT to change the price alone: sending it would un-hide a row the
   * laboratory switched off.
   */
  isActive?: boolean;
}

/**
 * What `PATCH /price-lists/:id/items/import` did with an edited price
 * spreadsheet. `skipped` holds the ids of rows whose test the catalogue no
 * longer has — they are counted rather than fatal, so a file edited a week ago
 * still imports, and the screen says how many did not land.
 */
export interface PriceImportResult {
  updated: number;
  added: number;
  unchanged: number;
  skipped: ObjectId[];
  /**
   * The prices that actually MOVED, each with what the list charged before —
   * which the screen cannot work out for itself, because by the time it sees
   * the new list the old price is gone.
   */
  changed: ImportedPrice[];
  list: PriceListRow;
  /**
   * Rows the file held with a test but no usable price. Counted by the CLIENT,
   * which read the file: they are never sent, so the server cannot know about
   * them, and to the person they are the same thing as a row the server could
   * not place.
   */
  blank?: number;
}

/** One price an import changed. */
export interface ImportedPrice {
  testId: ObjectId;
  price: number;
  /** What the list charged before, or null when the test was not priced at all. */
  was: number | null;
  action: 'added' | 'updated';
}

// ----- helpers ----------------------------------------------------------------

/** A category's parent id, whether the row embeds the record, the id, or nothing. */
export function categoryParentId(category: TestCategoryRow | null): ObjectId | null {
  const value = category?.parent;
  if (!value) return null;
  return typeof value === 'string' ? value : value._id;
}

/** The category id, whether the row embeds the record or just the id. */
export function categoryId(test: TestDefinitionRow | null): ObjectId | null {
  const value = test?.category;
  if (!value) return null;
  return typeof value === 'string' ? value : value._id;
}

/** A blank range, pre-filled with the widest age band. */
export function emptyReferenceRange(): ReferenceRange {
  return {
    gender: 'both',
    ageFrom: 0,
    ageTo: 120,
    normalFrom: 0,
    normalTo: 0,
    criticalLow: null,
    criticalHigh: null,
  };
}

// ----- groups -----------------------------------------------------------------

/** A test as a group carries it — populated on read, so the picker can add it straight to the basket. */
export interface TestGroupTest {
  _id: ObjectId;
  name: string;
  code: string;
  sampleType: SampleType;
  tubes?: TubeCode[];
  /** Hours. */
  turnaroundTime?: number;
}

/**
 * A bundle of tests the laboratory saves under one name — "Fever profile" — so
 * reception adds the lot to a visit in one click.
 *
 * A SHORTCUT only: the tests are priced from the price list as if picked one by
 * one, and neither the visit nor the invoice records that a group was used.
 */
export interface TestGroupRow extends SoftDeletable {
  name: string;
  /** Uppercased server-side; generated `TG-00001` when omitted. */
  code: string;
  /** Populated on read — a test deleted since simply stops coming back. */
  tests: TestGroupTest[];
  /** Where it sits among the groups reception sees; ties by name. */
  order?: number;
}

/** Ids on write: `tests` replaces the list whole, and at least one is required. */
export interface TestGroupPayload {
  name: string;
  /** Omit to let the backend generate `TG-00001`. */
  code?: string;
  tests: ObjectId[];
  order?: number;
}

