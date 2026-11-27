/**
 * The headings an analysis groups its parameters under — a urine analysis's
 * Physical, Chemical and Microscopic examinations.
 *
 * Shared, so a laboratory's own tests, the portal's template tests and result
 * entry all group exactly as the report the server lays out does.
 */

export interface TestSection {
  _id: string;
  name: string;
}

let counter = Math.floor(Math.random() * 0x1000000);

/**
 * A MongoDB ObjectId minted on this side — 24 hex characters: seconds, five
 * random bytes, a counter.
 *
 * Needed when a test is CREATED with parameters already placed under sections:
 * the server has not minted the sections' ids yet, so the client names them
 * and sends the same id as each parameter's `section`. The server keeps them.
 * `getRandomValues`, not `randomUUID`: the dashboard is opened over plain HTTP
 * on the LAN, where only the former is available.
 */
export function newSectionId(): string {
  const seconds = Math.floor(Date.now() / 1000)
    .toString(16)
    .padStart(8, '0');
  const random = Array.from(crypto.getRandomValues(new Uint8Array(5)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  counter = (counter + 1) % 0x1000000;
  return seconds + random + counter.toString(16).padStart(6, '0');
}

export interface SectionGroup<T> {
  /** Null for the parameters under no section. */
  section: TestSection | null;
  items: T[];
}

/**
 * Items grouped under their sections, in print order: the ungrouped first, then
 * each section in its order, with the items' own order kept inside each.
 *
 * A section with nothing under it is left out, and an item naming a section
 * that is not in the list counts as ungrouped — the reading the report makes of
 * a section removed since.
 */
export function groupBySection<T>(
  items: readonly T[],
  sections: readonly TestSection[] | null | undefined,
  sectionOf: (item: T) => string | null | undefined,
): SectionGroup<T>[] {
  const list = sections ?? [];
  const position = new Map(list.map((section, index) => [String(section._id), index]));
  const ungrouped: T[] = [];
  const buckets = list.map(() => [] as T[]);

  for (const item of items) {
    const index = position.get(String(sectionOf(item) ?? ''));
    if (index === undefined) ungrouped.push(item);
    else buckets[index].push(item);
  }

  const groups: SectionGroup<T>[] = ungrouped.length ? [{ section: null, items: ungrouped }] : [];
  list.forEach((section, index) => {
    if (buckets[index].length) groups.push({ section, items: buckets[index] });
  });
  return groups;
}

/**
 * Whether another section already has this name. The server refuses two
 * headings with one name (case-insensitive) — they would print one group split
 * in two — so the form says so before the save.
 */
export function sectionNameTaken(
  sections: readonly { _id?: string | null; name: string }[],
  name: string,
  exceptId?: string | null,
): boolean {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return false;
  return sections.some(
    (section) =>
      (!exceptId || section._id !== exceptId) && section.name.trim().toLowerCase() === wanted,
  );
}
