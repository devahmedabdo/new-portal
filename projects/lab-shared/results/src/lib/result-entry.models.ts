import type { TestSection } from '@lab-shared/catalogue';
import type { ReportHistogram } from '@lab-shared/reports';
import type {
  LocalizedText,
  ObjectId,
  ResultFlag,
  ResultReferenceRange,
  TestParameter,
} from '@lab-shared/models';

import type { CultureLogEntry, ResultCulture } from './culture/culture.models';

/**
 * What the result entry form reads and writes. The lab app fills it from its
 * own API (`GET /results/visit-items/:id/sheet`, `POST /results/visit-items/:id`);
 * the portal builds the same sheet from the platform's catalogue for a sample
 * patient, so an operator can try an analysis's form before any laboratory has it.
 */

// ----- the entry sheet --------------------------------------------------------

/** The interval resolved for THIS patient, with the population it belongs to. */
export interface SheetInterval extends ResultReferenceRange {
  profileName?: LocalizedText | null;
}

/** One column of the entry form: the composed parameter plus its interval. */
export interface SheetColumn extends TestParameter {
  /** Null when no configured interval covers this patient — never guessed. */
  interval: SheetInterval | null;
}

/**
 * One of the patient's earlier results for this analysis —
 * `GET /results/visit-items/:itemId/previous`. `values` is keyed by the
 * column's `_id` (the parameter link), holding only what was entered.
 */
export interface PreviousResult {
  date: string;
  visitCode?: string;
  values: Record<ObjectId, { value: string; flag: ResultFlag }>;
}

/**
 * `GET /results/visit-items/:itemId/sheet` — the form for one item, with every
 * interval already resolved server-side for this patient and this visit's
 * sample context. A preview: the save re-resolves and is what gets stored.
 */
export interface ResultSheet {
  visitItem: ObjectId;
  /** Who the intervals were chosen for — shown, because "normal" needs "for whom". */
  context: {
    gender?: 'male' | 'female' | null;
    ageDays?: number | null;
    pregnant?: boolean | null;
    trimester?: number | null;
  };
  parameters: SheetColumn[];
  /**
   * The test's section headings, in print order — each column names one by
   * `section`. Absent from an older API, which the form reads as no sections.
   */
  sections?: TestSection[];
  /**
   * Where this analysis's note STARTS — the test's own `reportComment`, TSH's
   * paragraph on what moves a TSH level. Only for a result being entered the
   * first time: an amendment keeps the note that was saved, including one the
   * technician deliberately cleared. Absent from an older API.
   */
  reportComment?: string;
  /**
   * The test's READY-MADE comments, in its own order — phrases the laboratory
   * writes again and again under this analysis ("Repeat after fasting 12 h").
   * Offered beside the note box; a tap adds one to the note. Absent from an
   * older API, which the form reads as none.
   */
  presetComments?: string[];
  /**
   * The analysis takes pictures with its result (a urine sediment, not a
   * fasting sugar) — the form offers the picker only then, and the server
   * refuses an upload otherwise.
   */
  acceptsImages?: boolean;
  /** A culture: the form asks for the growth and sensitivities (`culture`). */
  isCulture?: boolean;
  /**
   * The histograms the analyser sent with these values — WBC, RBC, PLT — to
   * look at while they are checked; never entered. Drawn as the report draws
   * them. Absent when there are none, and from the portal's trial sheet.
   */
  histograms?: ReportHistogram[];
  /**
   * The pictures attached to the result as they are NOW — the form shows these
   * rather than the visit row's copy, which a picture added or removed since
   * the visit was read does not match. Absent on a first entry, from the
   * portal's trial sheet, and from an API before 2026-12-05.
   */
  images?: ResultImageRow[];
}

/**
 * Who put the values in. An analyser is nobody: its result carries
 * `performedBy: null`, and this says which analyser it was.
 */
export interface ResultEntrySource {
  kind: 'manual' | 'instrument';
  instrument?: ObjectId | null;
  /** The analyser's name as it was when it sent the values. */
  instrumentName?: string | null;
  /** The analyser message the values came from. */
  message?: ObjectId | null;
}

/** The analyser's name when an analyser entered the values, else null. */
export function enteringInstrument(source: ResultEntrySource | null | undefined): string | null {
  if (source?.kind !== 'instrument') return null;
  return source.instrumentName?.trim() || '—';
}

/** A picture attached to a result. The bytes come from the image endpoint. */
export interface ResultImageRow {
  _id: ObjectId;
  name: string;
  mimeType: string;
  size: number;
  caption?: string | null;
  order: number;
}

/**
 * `POST /results/visit-items/:itemId`. Posting again for an item that already
 * has a result AMENDS it (`isAmended: true`) and clears any prior
 * verification; amending an already-verified item is rejected with 400.
 */
export interface ResultPayload {
  /** At least one entry. */
  items: ResultPayloadItem[];
  notes?: string | null;
  /**
   * Why the result is changed. Required to amend a VERIFIED one (which takes
   * `results:update` as well); kept on the result as `amendmentReason`.
   */
  amendmentReason?: string;
  /** Required on a culture (`isCulture` on the sheet), refused on any other. */
  culture?: ResultCulture;
}

/**
 * One reading. `unit` and `referenceRange` are for THIS result alone — the
 * catalogue is untouched: the range replaces the resolved interval for the
 * reading (stored with `source: 'custom'`, keeping the resolved critical limits
 * unless a custom unit is sent too), and a custom unit with no custom range is
 * not judged at all. Never for a calculated column.
 */
export interface ResultPayloadItem {
  parameterId: ObjectId;
  value: string;
  unit?: string;
  referenceRange?: CustomRange;
}

/** A range typed at entry: at least one of the three, `normalFrom ≤ normalTo`. */
export interface CustomRange {
  normalFrom?: number;
  normalTo?: number;
  displayText?: string;
}

// ----- what the form is opened on ---------------------------------------------

/**
 * One reading of the result an item already carries — what an amendment
 * starts from.
 */
export interface StoredReading {
  /** An id, or a populated row, depending on how the item was read. */
  parameter: ObjectId | { _id: ObjectId };
  value: string;
  flag?: ResultFlag;
  /** Typed at entry for this result alone; absent → the parameter's unit. */
  unit?: string | null;
  /** The interval it was judged against; `source: 'custom'` when typed at entry. */
  referenceRange?: ResultReferenceRange | null;
  /** The analyser's own flags, when an analyser entered it. */
  instrumentFlags?: string[] | null;
}

/** The result an item already carries; absent or empty on a first entry. */
export interface StoredResult {
  _id?: ObjectId;
  /** The note saved with it — an amendment reopens on it. */
  notes?: string | null;
  images?: ResultImageRow[];
  items?: StoredReading[];
  entrySource?: ResultEntrySource | null;
  culture?: ResultCulture | null;
}

/**
 * What the form is opened on — the lab app's visit item, or the portal's
 * stand-in for one. Only what the form reads: a lab `VisitItem` is one.
 */
export interface ResultEntryItem {
  /** What the backend is asked for the sheet of, and saves against. */
  _id: ObjectId;
  /** The visit it belongs to — what "print with the earlier results" opens. */
  visit?: ObjectId;
  /** One name — analyses carry no language pair; a bench row still sends a pair. */
  test: { name: string | LocalizedText };
  /** `verified` makes the save an amendment that needs a written reason. */
  status?: string;
  result?: StoredResult | null;
  /** A culture's readings on the bench, oldest first — a first entry starts from them. */
  cultureLog?: readonly CultureLogEntry[] | null;
}

/** What a save answers with — the result as stored, with the flags the server gave it. */
export interface SavedResult {
  _id: ObjectId;
  items?: readonly { flag: ResultFlag }[];
  images?: ResultImageRow[];
}
