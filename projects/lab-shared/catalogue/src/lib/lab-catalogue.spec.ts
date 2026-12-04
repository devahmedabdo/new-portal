import { describe, expect, it } from 'vitest';

import {
  canImport,
  hasDrift,
  importPayload,
  outstandingTests,
  summaryLines,
} from './catalogue-import';
import { isLinked, moveItem } from './parameter-links';
import {
  excludesFemaleConditions,
  FEMALE_ONLY_CONDITIONS,
  withoutExcludedConditions,
} from './reference-conditions';

describe('reference-profile conditions by gender', () => {
  it('excludes the women-only conditions for a male profile only', () => {
    expect(excludesFemaleConditions('male')).toBe(true);
    expect(excludesFemaleConditions('female')).toBe(false);
    // Gender-neutral keeps them: "pregnant" alone is a real profile.
    expect(excludesFemaleConditions('any')).toBe(false);
    expect(excludesFemaleConditions('')).toBe(false);
    expect(excludesFemaleConditions(undefined)).toBe(false);
  });

  it('names exactly the four conditions that describe women', () => {
    expect([...FEMALE_ONLY_CONDITIONS].sort()).toEqual(
      ['cyclePhase', 'menopausalStatus', 'pregnant', 'trimester'],
    );
  });

  /*
   * The bug this prevents: a male profile saved with `pregnant: true` matches
   * no patient, and nothing says so — the interval just never applies.
   */
  it('strips them from a male profile, and leaves everything else', () => {
    const conditions = {
      gender: 'male',
      age: { from: 18, unit: 'year' },
      pregnant: true,
      trimester: 2,
      menopausalStatus: 'postmenopausal',
      cyclePhase: 'luteal',
    };
    expect(withoutExcludedConditions(conditions, 'male')).toEqual({
      gender: 'male',
      age: { from: 18, unit: 'year' },
    });
    expect(withoutExcludedConditions(conditions, 'female')).toBe(conditions);
  });
});
import { normaliseCode, parameterFromTest, quickParameterBlocker } from './quick-parameter';

/**
 * The rules the dashboard and the portal share. Both apps import these exact
 * functions, so a case pinned here is pinned for both screens at once.
 */
describe('making a parameter from a test', () => {
  it('codes the parameter after its NAME, not after the test', () => {
    // The test's own code is a generated `TD-00001` in the dashboard, which is
    // what this rule exists to keep out of formulas and reports.
    expect(parameterFromTest({ code: 'TD-00001', name: ' Platelet Count ' })).toEqual({
      code: 'PLT',
      name: 'Platelet Count',
      valueType: 'numeric',
    });
  });

  it('needs no test code at all', () => {
    expect(quickParameterBlocker({ code: '', name: 'Glucose' })).toBeNull();
    expect(parameterFromTest({ code: '', name: 'Glucose' })).toEqual({
      code: 'GLU',
      name: 'Glucose',
      valueType: 'numeric',
    });
  });

  it('falls back to the test code when the name derives nothing', () => {
    expect(parameterFromTest({ code: 'td-1', name: 'صوديوم' })).toEqual({
      code: 'TD-1',
      name: 'صوديوم',
      valueType: 'numeric',
    });
  });

  it('waits for a name', () => {
    expect(quickParameterBlocker({ code: 'GLU', name: ' ' })).toBe('name');
    expect(parameterFromTest({ code: 'GLU', name: ' ' })).toBeNull();
  });


  it('normalises codes the way both APIs store them', () => {
    expect(normaliseCode('  hba1c ')).toBe('HBA1C');
    expect(normaliseCode(undefined)).toBe('');
  });
});

describe('editing an analysis parameter links', () => {
  it('moves one item by one place', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
  });

  it('refuses a move off either end instead of wrapping', () => {
    expect(moveItem(['a', 'b'], 0, -1)).toBeNull();
    expect(moveItem(['a', 'b'], 1, 1)).toBeNull();
  });

  it('spots a duplicate by id, or by code for a row not created yet', () => {
    const rows = [{ id: 'p1', code: 'HGB' }, { id: null, code: 'GLU' }];
    const read = (row: { id: string | null; code: string }) => row;
    expect(isLinked(rows, { id: 'p1' }, read)).toBe(true);
    expect(isLinked(rows, { id: null, code: 'glu' }, read)).toBe(true);
    expect(isLinked(rows, { id: 'p9', code: 'TSH' }, read)).toBe(false);
  });
});

describe('importing the catalogue', () => {
  const status = {
    categories: [],
    tests: [],
    totals: { tests: 120, imported: 90 },
  };

  it('counts what the laboratory is still missing', () => {
    expect(outstandingTests(status)).toBe(30);
    expect(outstandingTests(null)).toBe(0);
  });

  it('will not send an empty import', () => {
    expect(canImport({ all: false, categories: [] })).toBe(false);
    expect(canImport({ all: false, categories: ['c1'] })).toBe(true);
    expect(canImport({ all: true, categories: [] })).toBe(true);
  });

  it('sends everything OR the picked categories, never both', () => {
    expect(importPayload({ all: true, categories: ['c1'], addToPriceList: true })).toEqual({
      all: true,
      addToPriceList: true,
    });
    expect(importPayload({ all: false, categories: ['c1'], addToPriceList: false })).toEqual({
      categories: ['c1'],
      addToPriceList: false,
    });
  });

  it('asks for the platform’s version only when chosen — left out, the import stays additive', () => {
    expect(importPayload({ all: true, categories: [], addToPriceList: true, takePlatform: true })).toEqual({
      all: true,
      addToPriceList: true,
      takePlatform: true,
    });
    expect(importPayload({ all: true, categories: [], addToPriceList: true, takePlatform: false })).toEqual({
      all: true,
      addToPriceList: true,
    });
  });

  it('shows the link count only when the server reports it', () => {
    const base = {
      profiles: { created: 1, skipped: 0 },
      categories: { created: 2, skipped: 0 },
      tests: { created: 3, skipped: 0 },
      parameters: { created: 4, skipped: 0 },
      priced: 3,
    };
    expect(summaryLines(base).map((line) => line.key)).toEqual([
      'profiles',
      'categories',
      'tests',
      'parameters',
    ]);
    expect(summaryLines({ ...base, links: { created: 5, skipped: 1 } }).at(-1)).toEqual({
      key: 'links',
      created: 5,
      skipped: 1,
    });
  });

  it('flags drift only when there is some', () => {
    const base = {
      profiles: { created: 0, skipped: 0 },
      categories: { created: 0, skipped: 0 },
      tests: { created: 0, skipped: 0 },
      parameters: { created: 0, skipped: 0 },
      priced: 0,
    };
    expect(hasDrift(base)).toBe(false);
    expect(hasDrift({ ...base, outdated: 2 })).toBe(true);
    expect(hasDrift({ ...base, deprecated: 1 })).toBe(true);
  });
});

import { groupBySection, newSectionId, sectionNameTaken } from './test-sections';

describe('the sections a test groups its parameters under', () => {
  const sections = [
    { _id: 's1', name: 'Chemical examination' },
    { _id: 's2', name: 'Microscopic examination' },
  ];

  it('groups in print order: ungrouped first, then each section, keeping the order inside', () => {
    const rows = [
      { code: 'PUS', section: 's2' },
      { code: 'COL', section: null },
      { code: 'PRO', section: 's1' },
      { code: 'RBC', section: 's2' },
      { code: 'GLU', section: 's1' },
    ];
    const groups = groupBySection(rows, sections, (row) => row.section);
    expect(groups.map((group) => [group.section?.name ?? null, group.items.map((row) => row.code)])).toEqual([
      [null, ['COL']],
      ['Chemical examination', ['PRO', 'GLU']],
      ['Microscopic examination', ['PUS', 'RBC']],
    ]);
  });

  it('leaves out an empty section, and reads a removed one as ungrouped', () => {
    const groups = groupBySection([{ section: 'gone' }], sections, (row) => row.section);
    expect(groups).toEqual([{ section: null, items: [{ section: 'gone' }] }]);
    expect(groupBySection([], null, () => null)).toEqual([]);
  });

  it('mints ids the server accepts, and never the same one twice', () => {
    const ids = new Set(Array.from({ length: 50 }, () => newSectionId()));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{24}$/);
  });

  it('spots a repeated name the way the server does — ignoring case, and the section being renamed', () => {
    expect(sectionNameTaken(sections, ' chemical EXAMINATION ')).toBe(true);
    expect(sectionNameTaken(sections, 'Chemical examination', 's1')).toBe(false);
    expect(sectionNameTaken(sections, 'Physical examination')).toBe(false);
    expect(sectionNameTaken(sections, '  ')).toBe(false);
  });
});

describe('a quick parameter from a row not yet migrated to one name', () => {
  it('takes the English half of a legacy { ar, en } name', () => {
    const legacy = { code: 'td-9', name: { ar: 'جلوكوز', en: 'Glucose' } } as unknown as { code: string; name: string };
    expect(parameterFromTest(legacy)).toEqual({ code: 'GLU', name: 'Glucose', valueType: 'numeric' });
    expect(quickParameterBlocker({ code: 'glu', name: { ar: ' ', en: '' } } as unknown as { code: string; name: string })).toBe('name');
  });
});
