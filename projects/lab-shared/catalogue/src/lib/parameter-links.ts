/**
 * The small rules for editing which parameters an analysis links — shared, so
 * the portal's template tests and a laboratory's own tests reorder and refuse
 * duplicates identically.
 */

/**
 * The list with one item moved `delta` places, or `null` when the move would
 * fall off either end. Returns a new array; callers decide how to persist the
 * order (both apps send the whole new order in one save).
 *
 * Any distance, not just one place: an arrow key moves by one and a DRAG moves
 * by however far it was dragged, and both are this same rule.
 */
export function moveItem<T>(items: readonly T[], index: number, delta: number): T[] | null {
  const target = index + delta;
  if (index < 0 || index >= items.length) return null;
  if (target < 0 || target >= items.length) return null;
  const next = [...items];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

/**
 * Whether the analysis already links this parameter.
 *
 * Matched on the parameter's id when both sides have one, and on its CODE
 * otherwise — a row waiting to be created from the test has no id yet, and
 * linking a second row with the same code would be refused by the server's
 * one-row-per-(analysis, parameter) rule after the fact.
 */
export function isLinked<T>(
  items: readonly T[],
  candidate: { id?: string | null; code?: string | null },
  read: (item: T) => { id?: string | null; code?: string | null },
): boolean {
  const code = String(candidate.code ?? '').trim().toUpperCase();
  return items.some((item) => {
    const row = read(item);
    if (candidate.id && row.id) return String(row.id) === String(candidate.id);
    return Boolean(code) && String(row.code ?? '').trim().toUpperCase() === code;
  });
}
