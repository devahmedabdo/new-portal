import { LocalizedText, ObjectId } from './lis.models';
import { ReferenceGender, ResultFlag, ValueType } from './lis.enums';
import { ParameterReference } from './reference-profiles.models';

/**
 * One measurement of an analysis, as both apps read it: the lab app from its
 * catalogue (`GET /test-definitions/:id/parameters`) and the result sheet, the
 * portal from the platform's template catalogue.
 */

// ----- reference ranges -------------------------------------------------------

/**
 * One reference band. The backend picks the range matching the patient's
 * gender and age, then flags the value against it — a gender-specific range
 * wins over a `both` range covering the same age band, and a value with no
 * matching range is flagged `normal`.
 */
export interface ReferenceRange {
  _id?: ObjectId;
  gender: ReferenceGender;
  ageFrom: number;
  ageTo: number;
  normalFrom: number;
  normalTo: number;
  /** Below this raises a critical alert. */
  criticalLow?: number | null;
  /** Above this raises a critical alert. */
  criticalHigh?: number | null;
}

// ----- parameters -------------------------------------------------------------

/**
 * How a value is TYPED, at the domain level — never a component name.
 *
 * The server stores `select`; the result form decides that `select` is an
 * `<sa-select>`. Storing the component name instead would tie a laboratory's
 * data to one UI toolkit, and `MatSelect` in a medical database outlives the
 * framework.
 */
export const INPUT_TYPES = [
  'number',
  'text',
  'textarea',
  'select',
  'radio',
  'boolean',
  // Text with suggestions: the options offered as it is typed, any text kept.
  'combo',
] as const;
export type InputType = (typeof INPUT_TYPES)[number];

/** A derived value — `MCV = (HCT / RBC) * 10`, named by parameter CODE. */
export interface ParameterCalculation {
  formula: string;
  /** Derived server-side from the formula; read-only here. */
  dependsOn: string[];
  precision?: number | null;
}

/** What a qualitative answer means. Numeric flags come from the interval. */
export interface InterpretationRule {
  when: string;
  flag: ResultFlag;
  comment?: LocalizedText | null;
}

/**
 * One column of one analysis, as `GET /test-definitions/:id/parameters` returns
 * it: the link's own facts with the reusable definition already composed in.
 *
 * `_id` is the LINK's id — that is what result entry posts back and what a
 * stored result points at, so an old result keeps naming the exact row it was
 * entered against.
 */
export interface TestParameter {
  _id: ObjectId;
  /** The reusable definition behind this column. */
  parameter?: ObjectId;
  testDefinition?: ObjectId;
  name: string;
  code: string;
  /** The definition's report key; absent when this analysis set a label of its own. */
  reportKey?: string | null;
  unit?: string | null;
  valueType: ValueType;
  inputType: InputType;
  decimals?: number | null;
  entryMin?: number | null;
  entryMax?: number | null;
  options: string[];
  /** Where a FIRST entry starts this field; absent on a calculated column. */
  defaultValue?: string | null;
  references: ParameterReference[];
  calculation?: ParameterCalculation | null;
  interpretation: InterpretationRule[];
  order: number;
  /** The `_id` of the test section it prints under; absent or null when ungrouped. */
  section?: ObjectId | null;
  /**
   * The `LabParameter` id of the row this one is the ABSOLUTE count of — the
   * neutrophil count against the neutrophil percentage. The report prints the
   * pair on one row, this reading on a second line under the other.
   */
  absoluteOf?: ObjectId | null;
  required: boolean;
  visible: boolean;
  /**
   * Print this reading's earlier values on a report asked for them. If no row
   * of the analysis sets it, every printed row does; set on some, only those.
   */
  printPrevious?: boolean;
  /**
   * Offered on the result entry form. `false` keeps it off — and the server
   * then never requires it, since nobody is shown the field.
   */
  showInEntry?: boolean;
  /** Chart this reading's earlier values beside the analysis on a report asked for them. */
  showTrend?: boolean;
  /** A formula fills this column; the form must not accept typing into it. */
  isCalculated: boolean;
  needsReview?: boolean;
  /** @deprecated Legacy gender+age ranges, still returned for old rows. */
  referenceRanges?: ReferenceRange[];
}
