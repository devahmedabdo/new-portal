import { ageAt, formatAge } from '@lab-shared/reports';

/** A patient as `/patients/lookup` answers: the label is the name, the rest is `meta_fields`. */
export interface PatientLookupRow {
  _id: string;
  label: string;
  name?: string;
  code?: string;
  phone?: string;
  gender?: string;
  dateOfBirth?: string;
}

/** A registered patient who may be the one being typed in as new — and why. */
export interface PossibleDuplicate {
  row: PatientLookupRow;
  sameName: boolean;
  samePhone: boolean;
}

const MARKS = /[ً-ٰٟـ]/g;
const LETTERS: Record<string, string> = { أ: 'ا', إ: 'ا', آ: 'ا', ٱ: 'ا', ة: 'ه', ى: 'ي', ئ: 'ي', ی: 'ي', ؤ: 'و', ک: 'ك' };

/** Latin digits for Arabic-Indic and Persian ones. */
export function latinDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * A name as it is MEANT, not as it was typed — the server's folded search
 * (`search-pattern.ts`) read the other way: «أحمد  محمّد» and «احمد محمد» are
 * one name. For telling whether a typed name is a registered patient's.
 */
export function foldName(text: string | null | undefined): string {
  return latinDigits(String(text ?? ''))
    .replace(MARKS, '')
    .replace(/[أإآٱةىئیؤک]/g, (char) => LETTERS[char] ?? char)
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();
}

/**
 * The last nine digits of a phone — how the server finds a patient's records
 * by number however reception typed it (`phoneCandidatePattern`). Empty for
 * fewer than eight digits: a fragment names nobody.
 */
export function phoneTail(raw: string | null | undefined): string {
  const digits = latinDigits(String(raw ?? '')).replace(/\D+/g, '');
  return digits.length >= 8 ? digits.slice(-9) : '';
}

/**
 * Registered patients who may be the one being typed in: the same name, as
 * meant, or the same number. Each once, the ones matching on both first.
 *
 * A HINT, never a refusal: a family shares a phone, and two people share a
 * name. Reception, who has the patient in front of them, decides.
 */
export function possibleDuplicates(
  name: string,
  phone: string,
  rows: readonly PatientLookupRow[],
): PossibleDuplicate[] {
  const typedName = foldName(name);
  const typedTail = phoneTail(phone);
  const found = new Map<string, PossibleDuplicate>();
  for (const row of rows) {
    const sameName = !!typedName && foldName(row.name ?? row.label) === typedName;
    const samePhone = !!typedTail && phoneTail(row.phone) === typedTail;
    if (!sameName && !samePhone) continue;
    const known = found.get(row._id);
    found.set(row._id, {
      row,
      sameName: sameName || !!known?.sameName,
      samePhone: samePhone || !!known?.samePhone,
    });
  }
  return [...found.values()].sort((a, b) => Number(b.sameName && b.samePhone) - Number(a.sameName && a.samePhone));
}

/**
 * The line under a patient suggestion: code · phone · age — what tells two
 * «محمد أحمد» apart before one is picked. The age in the page's language.
 */
export function patientHint(row: Partial<PatientLookupRow> | null | undefined, language: 'ar' | 'en'): string {
  if (!row) return '';
  const age = ageAt(row.dateOfBirth);
  return [row.code, row.phone, age ? formatAge(age, language) : null].filter((part) => !!part).join(' · ');
}
