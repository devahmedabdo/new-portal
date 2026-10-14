import { PickerTest } from './picker-catalogue';

/** A test with its name and code folded once, so a keystroke only compares. */
export interface IndexedTest {
  test: PickerTest;
  code: string;
  name: string;
}

export function indexTests(tests: readonly PickerTest[]): IndexedTest[] {
  return tests.map((test) => ({ test, code: fold(test.code), name: fold(textOf(test.name)) }));
}

/**
 * The tests matching what was typed, the closest first.
 *
 * Every word typed has to appear in the name or the code, in any order —
 * "blood count" finds "Complete Blood Count". The rows then come in three
 * bands, each in the catalogue's own order: the code typed exactly, a code or
 * name that starts with it, and the rest. That is what lets reception type
 * "glu" and press Enter for GLU, rather than for whichever glucose test sorts
 * first by code.
 */
export function searchTests(tests: readonly IndexedTest[], typed: string): PickerTest[] {
  const query = fold(typed);
  if (!query) return tests.map((entry) => entry.test);

  const words = query.split(' ');
  const bands: PickerTest[][] = [[], [], []];
  for (const entry of tests) {
    const haystack = `${entry.code} ${entry.name}`;
    if (!words.every((word) => haystack.includes(word))) continue;
    const band =
      entry.code === query ? 0 : entry.code.startsWith(query) || entry.name.startsWith(query) ? 1 : 2;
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
