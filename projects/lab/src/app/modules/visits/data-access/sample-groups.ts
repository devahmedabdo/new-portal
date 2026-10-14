import { TubeCode, tubesOf } from '@space/core-lab-catalogue';

import { SampleType } from '../../../core/models/lis.enums';
import { VisitItem } from './visits.models';

/**
 * One tube drawn for a visit, and the tests that go into it — one row in the
 * collection dialog, one printed tube label.
 */
export interface SampleGroup {
  /** What the group is keyed by: `tube:serum`, or `type:blood` when the tests name no tube. */
  key: string;
  /** The tube drawn, or null for tests that name none. */
  tube: TubeCode | null;
  sampleType: SampleType;
  items: VisitItem[];
}

/**
 * A visit's tests, grouped into the tubes it draws.
 *
 * A test names every tube it can be RUN FROM — serum or heparin plasma, say —
 * so the grouping chooses. One tube per distinct choice: a test that accepts
 * several joins a tube the visit is already drawing, and where nothing is open
 * yet it takes the tube most of the visit's other tests need. One arm, one tube,
 * rather than one tube per test.
 *
 * A test that names no tube falls into its sample type (blood, urine…), which is
 * still one tube per type. A code this version of the app does not know is
 * ignored, exactly as it is everywhere else a tube is read.
 *
 * Groups come in the order their first test appears, so the dialog and the
 * labels follow the visit's own order.
 */
export function sampleGroups(items: readonly VisitItem[]): SampleGroup[] {
  // How many of the visit's tests would accept each tube: what makes a
  // serum-or-plasma test join the tube the rest of the visit already needs.
  const demand = new Map<TubeCode, number>();
  for (const item of items) {
    for (const code of tubeCodes(item)) demand.set(code, (demand.get(code) ?? 0) + 1);
  }

  const groups = new Map<string, SampleGroup>();
  for (const item of items) {
    const codes = tubeCodes(item);
    const tube = codes.length ? pickTube(codes, groups, demand) : null;
    const key = tube ? `tube:${tube}` : `type:${item.test.sampleType}`;

    const group = groups.get(key);
    if (group) {
      group.items.push(item);
    } else {
      groups.set(key, { key, tube, sampleType: item.test.sampleType, items: [item] });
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
): TubeCode {
  const open = codes.find((code) => groups.has(`tube:${code}`));
  if (open) return open;
  return codes.reduce((best, code) =>
    (demand.get(code) ?? 0) > (demand.get(best) ?? 0) ? code : best,
  );
}
