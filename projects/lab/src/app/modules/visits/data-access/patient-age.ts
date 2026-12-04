/** Age from a date of birth, in the unit a laboratory says it in: years, then months, then days. */
export function patientAge(
  dateOfBirth: string | null | undefined,
  now = Date.now(),
): { unit: 'years' | 'months' | 'days'; n: number } | null {
  if (!dateOfBirth) return null;
  const born = new Date(dateOfBirth).getTime();
  if (Number.isNaN(born)) return null;
  const days = Math.max(0, Math.floor((now - born) / 86_400_000));
  if (days >= 365) return { unit: 'years', n: Math.floor(days / 365.2425) };
  if (days >= 31) return { unit: 'months', n: Math.floor(days / 30.44) };
  return { unit: 'days', n: days };
}

/**
 * Age as years, months and days — what a sampling sheet prints ("75 Y 3 M 12 D").
 * Counted on the calendar, so a birthday today is a whole year and no days.
 */
export function patientAgeParts(
  dateOfBirth: string | null | undefined,
  now = new Date(),
): { y: number; m: number; d: number } | null {
  if (!dateOfBirth) return null;
  const born = new Date(dateOfBirth);
  if (Number.isNaN(born.getTime()) || born > now) return null;
  let y = now.getFullYear() - born.getFullYear();
  let m = now.getMonth() - born.getMonth();
  let d = now.getDate() - born.getDate();
  if (d < 0) {
    // Borrow the days of the month before this one.
    d += new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    m -= 1;
  }
  if (m < 0) {
    m += 12;
    y -= 1;
  }
  return { y, m, d };
}
