import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/lis.models';
import {
  ReferenceGender,
  SampleType,
  ValueType,
} from '../../../core/models/lis.enums';

/**
 * The test catalogue (API guide sections 5.2 and 5.3): categories, test
 * definitions, and the parameters inside a definition.
 *
 * A test definition is the catalogue entry ("CBC"); its parameters are the
 * individual measurements (HGB, WBC), and each parameter's reference ranges
 * are what flag a result as low / high / critical downstream.
 */

// ----- categories -------------------------------------------------------------

export interface TestCategoryRow extends SoftDeletable {
  name: LocalizedText;
  /** Uppercased server-side. */
  code: string;
  /** `#RRGGBB`. */
  color?: string | null;
}

export interface TestCategoryPayload {
  name: LocalizedText;
  /** Omit to let the backend generate `TC-00001`. */
  code?: string;
  color?: string | null;
}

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

export interface TestParameter {
  _id: ObjectId;
  testDefinition?: ObjectId;
  name: LocalizedText;
  code: string;
  unit?: string | null;
  valueType: ValueType;
  order: number;
  referenceRanges: ReferenceRange[];
}

export interface TestParameterPayload {
  name: LocalizedText;
  code: string;
  unit?: string | null;
  valueType: ValueType;
  order: number;
  referenceRanges: ReferenceRange[];
}

// ----- definitions ------------------------------------------------------------

export interface TestDefinitionRow extends SoftDeletable {
  category: ObjectId | TestCategoryRow;
  name: LocalizedText;
  code: string;
  sampleType: SampleType;
  sampleVolume?: number | null;
  /** Hours. */
  turnaroundTime: number;
  method?: LocalizedText | null;
  defaultPrice: number;
  parameters?: TestParameter[];
}

export interface TestDefinitionPayload {
  category: ObjectId;
  name: LocalizedText;
  /** Omit to let the backend generate `TD-00001`; a typed one is kept verbatim. */
  code?: string;
  sampleType: SampleType;
  sampleVolume?: number | null;
  turnaroundTime?: number;
  method?: LocalizedText | null;
  defaultPrice?: number;
  /** Parameters may be created inline or added later. */
  parameters?: TestParameterPayload[];
}

// ----- price lists (section 5.4) ----------------------------------------------

export interface PriceListItem {
  testId: ObjectId | TestDefinitionRow;
  price: number;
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
}

// ----- helpers ----------------------------------------------------------------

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
