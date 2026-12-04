import { TubeCode, tubesOf } from '@lab-shared/catalogue';

import { SampleType } from '../../../core/models/lis.enums';
import { VisitItem } from './visits.models';

/**
 * One tube drawn for a visit, and the tests that go into it — one row in the
 * collection dialog, one printed tube label.
 */
export interface SampleGroup {
  /**
   * What the group is keyed by: `sample:V-00042-1` for a tube drawn, else
   * `tube:serum`, or `type:blood` when the tests name no tube.
   */
  key: string;
  /** The tube drawn, or null for tests that name none. */
  tube: TubeCode | null;
  sampleType: SampleType;
  items: VisitItem[];
  /** The main section the tube is drawn for, where tubes go by section (`''`: tests in none). */
  section?: string;
  /**
   * The tube's own sample ID, `<visit code>-<n>`, once it is drawn — what its
   * label prints and what an analyser reads. Absent for a tube not drawn yet,
   * and for a visit collected before tube IDs (its label is the visit's code).
   */
  sampleId?: string;
}

/**
 * A visit's tests, grouped into the tubes it draws.
 *
 * A tube already DRAWN is the tube it was given: its tests share one sample ID
 * (`<visit code>-<n>`, 2026-12-02), so the fasting and the after-meal glucose are
 * two tubes even though both are fluoride. Pass the visit's code: a visit
 * collected before tube IDs carries it on every tube, and is grouped by the
 * rule below as it always was.
 *
 * The rest by the rule — the SAME as the server's `groupIntoTubes`
 * (`libs/shared/src/labs/sample-tubes.ts`): change both. A test names every
 * tube it can be RUN FROM — serum or heparin plasma, say — so the grouping
 * chooses. One tube per distinct choice: a test that accepts several joins a
 * tube the visit is already drawing, and where nothing is open yet it takes the
 * tube most of the visit's other tests need. One arm, one tube, rather than one
 * tube per test.
 *
 * A test that names no tube falls into its sample type (blood, urine…), which is
 * still one tube per type. A code this version of the app does not know is
 * ignored, exactly as it is everywhere else a tube is read.
 *
 * With `bySection` — the laboratory draws one tube per main section
 * (`tubePerSection`, 2026-12-03) — all of that happens within a section: a CBC
 * and an HbA1c are both EDTA, but haematology and chemistry each get a tube.
 *
 * Groups come in the order their first test appears, so the dialog and the
 * labels follow the visit's own order.
 */
export function sampleGroups(
  items: readonly VisitItem[],
  visitCode?: string | null,
  options: { bySection?: boolean } = {},
): SampleGroup[] {
  const first = new Map<SampleGroup, number>();
  const drawn = new Map<string, SampleGroup>();
  const rest: VisitItem[] = [];

  items.forEach((item, index) => {
    const sampleId = tubeSampleIdOf(item, visitCode);
    if (!sampleId) {
      rest.push(item);
      return;
    }
    const key = `sample:${sampleId.toUpperCase()}`;
    const group = drawn.get(key);
    if (group) {
      group.items.push(item);
      return;
    }
    const created: SampleGroup = {
      key,
      tube: drawnTube(item),
      sampleType: item.test.sampleType,
      items: [item],
      sampleId,
    };
    drawn.set(key, created);
    first.set(created, index);
  });

  for (const group of byTheRule(rest, !!options.bySection)) first.set(group, items.indexOf(group.items[0]));
  return [...first].sort((a, b) => a[1] - b[1]).map(([group]) => group);
}

/** The sample ID of the tube an item was drawn into — never the visit's own code. */
export function tubeSampleIdOf(item: VisitItem, visitCode?: string | null): string | null {
  const barcode = item.status === 'pending' ? '' : (item.sample?.barcode ?? '').trim();
  if (!barcode || !visitCode) return null;
  return barcode.toUpperCase() === visitCode.trim().toUpperCase() ? null : barcode;
}

/** The tube a drawn item went into, as the server recorded it — else as its test names it. */
function drawnTube(item: VisitItem): TubeCode | null {
  const known = tubesOf(item.sample?.tube ? [item.sample.tube] : []).map((tube) => tube.code);
  if (known.length) return known[0];
  if (item.sample?.tube === null) return null;
  return tubeCodes(item)[0] ?? null;
}

/** The main section a test is run in: its category's parent, else the category — `''` for none. */
export function sectionOf(item: VisitItem): string {
  const category = item.test.category;
  if (!category) return '';
  if (typeof category !== 'object') return String(category);
  return String(category.parent ?? category._id);
}

function byTheRule(items: readonly VisitItem[], bySection: boolean): SampleGroup[] {
  // How many of the tests would accept each tube: what makes a serum-or-plasma
  // test join the tube the rest of the visit already needs.
  const demand = new Map<TubeCode, number>();
  for (const item of items) {
    for (const code of tubeCodes(item)) demand.set(code, (demand.get(code) ?? 0) + 1);
  }

  const groups = new Map<string, SampleGroup>();
  for (const item of items) {
    const section = bySection ? sectionOf(item) : null;
    const suffix = section === null ? '' : `|section:${section}`;
    const codes = tubeCodes(item);
    const tube = codes.length ? pickTube(codes, groups, demand, suffix) : null;
    const key = (tube ? `tube:${tube}` : `type:${item.test.sampleType}`) + suffix;

    const group = groups.get(key);
    if (group) {
      group.items.push(item);
    } else {
      groups.set(key, { key, tube, sampleType: item.test.sampleType, items: [item], ...(section === null ? {} : { section }) });
    }
  }
  return [...groups.values()];
}

/** The tubes a test can be run from, deduped and in the catalogue's order. */
function tubeCodes(item: VisitItem): TubeCode[] {
  return [...new Set(tubesOf(item.test.tubes).map((tube) => tube.code))];
}

/**
 * Which of a test's tubes to draw it into: one already being drawn, else the one
 * most of the visit's tests accept. The test's own order settles a tie, so the
 * tube a laboratory listed first is the one it gets.
 */
function pickTube(
  codes: readonly TubeCode[],
  groups: ReadonlyMap<string, SampleGroup>,
  demand: ReadonlyMap<TubeCode, number>,
  suffix: string,
): TubeCode {
  // A tube already being drawn — for this section, where tubes go by section.
  const open = codes.find((code) => groups.has(`tube:${code}${suffix}`));
  if (open) return open;
  return codes.reduce((best, code) =>
    (demand.get(code) ?? 0) > (demand.get(best) ?? 0) ? code : best,
  );
}
