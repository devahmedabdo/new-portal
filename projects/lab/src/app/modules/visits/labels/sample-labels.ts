import { TubeCode } from '@lab-shared/catalogue';

import { SampleType } from '../../../core/models/lis.enums';
import { SampleGroup } from '../data-access/sample-groups';
import { VisitRow, visitPatient } from '../data-access/visits.models';

/**
 * The tube label sizes on offer, width × height in millimetres. 50 × 25 is the
 * commonest thermal tube label; the others are what label printers ship with.
 */
export const SAMPLE_LABEL_SIZES = ['50x25', '40x25', '38x25', '60x40'] as const;
export type SampleLabelSize = (typeof SAMPLE_LABEL_SIZES)[number];

export function labelSize(size: SampleLabelSize): { width: number; height: number } {
  const [width, height] = size.split('x').map(Number);
  return { width, height };
}

/** "50 × 25 mm". */
export function labelSizeName(size: SampleLabelSize): string {
  const { width, height } = labelSize(size);
  return `${width} × ${height} mm`;
}

/** What one tube label prints. */
export interface SampleLabelData {
  /**
   * The TUBE's sample ID, `<visit code>-<n>`, once it is drawn — what an
   * analyser reads, and asks for that tube's tests only. Before it is drawn, and
   * on a visit collected before tube IDs, the visit's code: the whole visit.
   */
  barcode: string;
  patientName: string;
  /** When the tube was drawn, or the visit's date before it is. */
  date: string | null;
  /** The tube drawn; null prints the sample type instead. */
  tube: TubeCode | null;
  sampleType: SampleType;
  /** What the tests this tube is for are called on it — `labelTestName`. */
  tests: string[];
}

/**
 * What a tube label calls a test: its abbreviation (`shortName` — CBC, CR,
 * FBS), else a code that reads as one, else its name. A code of digits — an
 * old system's `230` — or a generated `TD-00001` says nothing at the bench,
 * which is why the abbreviation exists (the owner, 2026-12-03).
 */
export function labelTestName(test: {
  name: string;
  code?: string | null;
  shortName?: string | null;
}): string {
  const short = test.shortName?.trim();
  if (short) return short;
  const code = test.code?.trim() ?? '';
  if (/[a-z]/i.test(code) && !/^TD-\d+$/i.test(code)) return code;
  return test.name || code;
}

/** What a label's test line prints: the tests it has room for, and how many it leaves out. */
export interface FittedTests {
  shown: string[];
  /** Printed as `+N` after them; 0 prints nothing. */
  more: number;
}

/** The bottom line's type size, in millimetres — `.label__bottom` in `SampleLabel`. */
const TESTS_FONT_MM = 2.1;
/** One character's width at that size, generously: a capital in a sans-serif, with room to spare. */
const CHAR_MM = TESTS_FONT_MM * 0.68;
/** `' · '` between two tests. */
const SEPARATOR = 3;

/**
 * The tests a label has room for, in order, and how many it leaves out (the
 * owner, 2026-12-03: «لما يبقي فيه تحاليل كتير سيرم» — a serum tube for a dozen
 * chemistries cannot name them all on 50 mm). Before this the line clamp cut the
 * list wherever it ran out, and nothing on the tube said that anything was missing;
 * now the cut is made HERE, between two tests, and says `+N`.
 *
 * Measured in characters against a conservative width per character, so what is
 * chosen fits: a little room wasted beats a `+3` that is itself cut off. `specimen`
 * is the characters of anything sharing the line (up to 45 % of it) — nothing on
 * the label since the sample moved up beside the ID (2026-12-03).
 */
export function fitLabelTests(
  tests: readonly string[],
  room: { widthMm: number; lines: number; specimen: number },
): FittedTests {
  const specimenMm = Math.min(room.widthMm * 0.45, room.specimen * CHAR_MM * 1.1);
  const lineMm = room.widthMm - 3 /* padding */ - specimenMm - 1 /* gap */;
  const perLine = Math.max(6, Math.floor(lineMm / CHAR_MM));
  /** `' +N'` for the tests after this one. */
  const marker = (after: number) => (after > 0 ? 2 + String(after).length : 0);

  const shown: string[] = [];
  let line = 0;
  let used = 0;
  for (let i = 0; i < tests.length; i++) {
    const length = tests[i].length;
    const reserve = (onLine: number) => (onLine === room.lines - 1 ? marker(tests.length - i - 1) : 0);
    if (used + (used ? SEPARATOR : 0) + length + reserve(line) <= perLine) {
      used += (used ? SEPARATOR : 0) + length;
    } else if (line < room.lines - 1 && length + reserve(line + 1) <= perLine) {
      line++;
      used = length;
    } else {
      break;
    }
    shown.push(tests[i]);
  }
  // Never a label that names nothing: the first test prints, cut short if it must.
  if (!shown.length && tests.length) shown.push(tests[0]);
  return { shown, more: tests.length - shown.length };
}

/**
 * One label per container: the tube's sample ID, the patient, the container and
 * the abbreviations of the tests drawn into it — so a tube read at the bench
 * says what it is for without a lookup.
 */
export function sampleLabels(visit: VisitRow, groups: readonly SampleGroup[]): SampleLabelData[] {
  const patient = visitPatient(visit);
  return groups.map((group) => ({
    barcode: group.sampleId ?? visit.code,
    patientName: patient?.name ?? '',
    date:
      group.items.find((item) => item.sample?.collectedAt)?.sample?.collectedAt ??
      visit.createdAt ??
      null,
    tube: group.tube,
    sampleType: group.sampleType,
    tests: group.items.map((item) => labelTestName(item.test)),
  }));
}
