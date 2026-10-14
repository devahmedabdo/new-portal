/**
 * The number in a field the user is typing into — or `undefined` while it is
 * still partial.
 *
 * The number inputs here save as they are typed and are bound back to the
 * stored value. Taken literally, "62." is 62, and writing 62 back into the
 * box deletes the point the user just typed — "62.5" becomes impossible to
 * enter. (Some browsers report "62." as an empty value instead, which would
 * write back 0.) So only a finished number — digits, optionally a point and
 * more digits — is committed; an empty field is committed on `change`, when
 * the user leaves it.
 */
export function typedNumber(raw: string): number | undefined {
  const text = raw.trim();
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : undefined;
}
