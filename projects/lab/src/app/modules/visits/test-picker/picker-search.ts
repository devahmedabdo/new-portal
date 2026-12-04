import { PickerTest } from './picker-catalogue';

/** A test with its name, code and abbreviation folded once, so a keystroke only compares. */
export interface IndexedTest {
  test: PickerTest;
  code: string;
  /** The tube label's abbreviation (`shortName`), `''` where it has none. */
  short: string;
  name: string;
}

export function indexTests(tests: readonly PickerTest[]): IndexedTest[] {
  return tests.map((test) => ({
    test,
    code: fold(test.code),
    short: fold(test.shortName ?? ''),
    name: fold(textOf(test.name)),
  }));
}

/**
 * The tests matching what was typed, the closest first.
 *
 * Every word typed has to appear in the name, the code or the abbreviation, in
 * any order — "blood count" finds "Complete Blood Count", "cr" finds creatinine
 * coded `12`. The rows then come in three bands, each in the catalogue's own
 * order: the code or abbreviation typed exactly, one of the three that starts
 * with it, and the rest. That is what lets reception type "glu" and press Enter
 * for GLU, rather than for whichever glucose test sorts first by code.
 */
export function searchTests(tests: readonly IndexedTest[], typed: string): PickerTest[] {
  const query = fold(typed);
  if (!query) return tests.map((entry) => entry.test);

  const words = query.split(' ');
  const bands: PickerTest[][] = [[], [], []];
  for (const entry of tests) {
    const haystack = `${entry.code} ${entry.short} ${entry.name}`;
    if (!words.every((word) => haystack.includes(word))) continue;
    const exact = entry.code === query || (entry.short !== '' && entry.short === query);
    const starts =
      entry.code.startsWith(query) ||
      (entry.short !== '' && entry.short.startsWith(query)) ||
      entry.name.startsWith(query);
    const band = exact ? 0 : starts ? 1 : 2;
    bands[band].push(entry.test);
  }
  return bands.flat();
}

/**
 * Lower case, single spaces, and Arabic spelled one way: no diacritics or
 * tatweel, every alef as ا, ة as ه and ى as ي — the variants a name is typed
 * with as often as it is stored with.
 */
function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A name is text; a bilingual one is searched in both languages. */
function textOf(name: unknown): string {
  if (typeof name === 'string') return name;
  if (name && typeof name === 'object') return Object.values(name).filter((v) => typeof v === 'string').join(' ');
  return '';
}
