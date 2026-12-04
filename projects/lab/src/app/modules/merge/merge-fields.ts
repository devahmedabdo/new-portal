import { patientAge } from '../patients/data-access/patients.models';
import { DoctorReviewRecord, MergeKind, PatientReviewRecord, ReviewRecord } from './data-access/merge.models';

type Translate = (key: string, params?: Record<string, unknown>) => string;

/**
 * One field of the record kept that a merge may take from the others — a
 * phone only the duplicate had, the spelling of a name.
 *
 * The server takes nothing by itself: the screen sends, in `profile`, only the
 * fields whose chosen value differs from the kept record's own.
 */
export interface MergeField {
  key: string;
  labelKey: string;
  /** The record's value; `null` when it has none. */
  value(record: ReviewRecord): unknown;
  /** How a value reads in the table and among the choices. */
  display(value: unknown, t: Translate): string;
  /** What tells two values apart (two spellings of one insurer are one). Defaults to the value itself. */
  identity?(value: unknown): string;
  /** The `profile` entries this field sends when its choice changes the record kept. */
  payload?(value: unknown): Record<string, unknown>;
  /** A value made of all of them, offered beside each one — notes, where every line may matter. */
  combine?(values: unknown[]): unknown;
}

/** One value a field may take, from the records ticked. */
export interface FieldOption {
  id: string;
  value: unknown;
  /** Combined from every record (`MergeField.combine`). */
  combined: boolean;
}

const text = (value: unknown): string | null => {
  const trimmed = typeof value === 'string' ? value.trim() : value == null ? '' : String(value);
  return trimmed ? trimmed : null;
};
const plain = (value: unknown) => (value == null || value === '' ? '—' : String(value));
const day = (value: unknown) => (typeof value === 'string' && value ? value.slice(0, 10) : null);

/** Every distinct note, each once, in the order the records are listed. */
const joinNotes = (values: unknown[]) => [...new Set(values.map(text).filter((note): note is string => !!note))].join('\n');

const PATIENT_FIELDS: MergeField[] = [
  { key: 'name', labelKey: 'lis.patients.fields.name', value: (r) => text(r.name), display: plain },
  {
    key: 'gender',
    labelKey: 'lis.patients.fields.gender',
    value: (r) => (r as PatientReviewRecord).gender ?? null,
    display: (value, t) => (value ? t(`lis.gender.${value}`) : '—'),
  },
  {
    key: 'dateOfBirth',
    labelKey: 'lis.patients.fields.dateOfBirth',
    value: (r) => day((r as PatientReviewRecord).dateOfBirth),
    display: (value, t) => {
      if (!value) return '—';
      const age = patientAge(String(value));
      return age == null ? String(value) : `${value} · ${t('lis.merge.age', { age })}`;
    },
  },
  { key: 'phone', labelKey: 'lis.patients.fields.phone', value: (r) => text((r as PatientReviewRecord).phone), display: plain },
  { key: 'nationalId', labelKey: 'lis.patients.fields.nationalId', value: (r) => text((r as PatientReviewRecord).nationalId), display: plain },
  { key: 'bloodGroup', labelKey: 'lis.patients.fields.bloodGroup', value: (r) => text((r as PatientReviewRecord).bloodGroup), display: plain },
  {
    key: 'insuranceCompany',
    labelKey: 'lis.patients.fields.insuranceCompany',
    value: (r) => (r as PatientReviewRecord).insuranceCompany ?? null,
    display: (value) => plain((value as { name?: string | null } | null)?.name),
    identity: (value) => String((value as { _id?: string } | null)?._id ?? ''),
    payload: (value) => ({ insuranceCompany: (value as { _id?: string } | null)?._id ?? null }),
  },
  {
    key: 'insuranceCardNumber',
    labelKey: 'lis.patients.fields.insuranceCardNumber',
    value: (r) => text((r as PatientReviewRecord).insuranceCardNumber),
    display: plain,
  },
  {
    key: 'notes',
    labelKey: 'lis.patients.fields.notes',
    value: (r) => text((r as PatientReviewRecord).notes),
    display: plain,
    combine: joinNotes,
  },
];

const DOCTOR_FIELDS: MergeField[] = [
  { key: 'name', labelKey: 'lis.doctors.fields.name', value: (r) => text(r.name), display: plain },
  { key: 'specialty', labelKey: 'lis.doctors.fields.specialty', value: (r) => text((r as DoctorReviewRecord).specialty), display: plain },
  { key: 'phone', labelKey: 'lis.doctors.fields.phone', value: (r) => text((r as DoctorReviewRecord).phone), display: plain },
  {
    key: 'commission',
    labelKey: 'lis.doctors.commission.column',
    value: (r) => {
      const doctor = r as DoctorReviewRecord;
      return doctor.commissionEnabled ? { enabled: true, rate: doctor.commissionRate } : { enabled: false, rate: 0 };
    },
    display: (value, t) => {
      const commission = value as { enabled: boolean; rate: number };
      return commission?.enabled ? `${commission.rate}%` : t('lis.doctors.commission.off');
    },
    payload: (value) => {
      const commission = value as { enabled: boolean; rate: number };
      return { commissionEnabled: commission.enabled, commissionRate: commission.enabled ? commission.rate : 0 };
    },
  },
  {
    key: 'notes',
    labelKey: 'lis.doctors.fields.notes',
    value: (r) => text((r as DoctorReviewRecord).notes),
    display: plain,
    combine: joinNotes,
  },
];

export const MERGE_FIELDS: Record<MergeKind, readonly MergeField[]> = {
  patients: PATIENT_FIELDS,
  doctors: DOCTOR_FIELDS,
};

const empty = (value: unknown) => value == null || value === '';
export const identityOf = (field: MergeField, value: unknown) => (field.identity ? field.identity(value) : JSON.stringify(value ?? null));

/**
 * The values a field may take once merged: each distinct one among the kept
 * record and those ticked (the kept record's first), and — for a field that
 * combines — all of them together when they differ. Empty values are never
 * offered: a merge never empties a field the records filled.
 */
export function fieldOptions(field: MergeField, kept: ReviewRecord, ticked: readonly ReviewRecord[]): FieldOption[] {
  const options: FieldOption[] = [];
  const seen = new Set<string>();
  for (const record of [kept, ...ticked]) {
    const value = field.value(record);
    if (empty(value)) continue;
    const id = identityOf(field, value);
    if (seen.has(id)) continue;
    seen.add(id);
    options.push({ id, value, combined: false });
  }
  if (field.combine && options.length > 1) {
    const value = field.combine(options.map((option) => option.value));
    options.push({ id: `combined:${identityOf(field, value)}`, value, combined: true });
  }
  return options;
}

/**
 * The option a field starts on: the kept record's own value when it has one,
 * else the first a ticked record holds — so a phone only the duplicate had is
 * carried over unless the person says otherwise.
 */
export function defaultOption(
  field: MergeField,
  kept: ReviewRecord,
  options: readonly FieldOption[],
  records: readonly ReviewRecord[] = [],
): FieldOption | null {
  // Files of both sexes: the sex with the most visits (the owner, 2026-12-01).
  if (field.key === 'gender' && options.length > 1) {
    const sex = majoritySex(records, (kept as PatientReviewRecord).gender);
    const option = sex ? options.find((candidate) => candidate.id === identityOf(field, sex)) : null;
    if (option) return option;
  }
  const own = field.value(kept);
  if (!empty(own)) return options.find((option) => option.id === identityOf(field, own)) ?? null;
  return options[0] ?? null;
}

/**
 * The sex a merged patient takes when its files disagree — the one with the
 * most VISITS, then the one with more files, then the kept file's own (the
 * owner, 2026-12-01: «٣٢ زيارة، ٣٠ ذكر و٢ أنثى يبقى ذكر»). Null when they agree.
 * Mirrors the server's `majoritySex` (`auto-merge.ts`), which the merge of a
 * whole list uses — change both.
 */
export function majoritySex(records: readonly ReviewRecord[], keptSex: string | undefined): string | null {
  const tally = new Map<string, { visits: number; files: number }>();
  for (const record of records) {
    const sex = (record as PatientReviewRecord).gender;
    if (!sex) continue;
    const row = tally.get(sex) ?? { visits: 0, files: 0 };
    row.visits += record.holds['visits'] ?? 0;
    row.files += 1;
    tally.set(sex, row);
  }
  if (tally.size < 2) return null;
  return [...tally.entries()].sort(
    ([sexA, a], [sexB, b]) => b.visits - a.visits || b.files - a.files || (sexA === keptSex ? -1 : sexB === keptSex ? 1 : 0),
  )[0][0];
}

/**
 * `profile` for `POST /merge/<kind>`: each field whose chosen value is not the
 * kept record's own. Nothing else is sent, so a merge that takes nothing from
 * the others leaves the record kept exactly as it was.
 */
export function profileOf(
  fields: readonly MergeField[],
  kept: ReviewRecord,
  chosen: ReadonlyMap<string, FieldOption | null>,
): Record<string, unknown> {
  const profile: Record<string, unknown> = {};
  for (const field of fields) {
    const option = chosen.get(field.key);
    if (!option) continue;
    if (option.id === identityOf(field, field.value(kept))) continue;
    Object.assign(profile, field.payload ? field.payload(option.value) : { [field.key]: option.value });
  }
  return profile;
}

/** What gives a person pause before they merge: why these may NOT be one person. */
export interface MergeWarning {
  key: string;
  tone: 'error' | 'warning' | 'neutral';
}

export function mergeWarnings(kind: MergeKind, records: readonly ReviewRecord[]): MergeWarning[] {
  const distinct = (values: unknown[]) => new Set(values.filter((value) => !empty(value)).map((value) => JSON.stringify(value))).size;
  const warnings: MergeWarning[] = [];
  if (kind === 'patients') {
    const patients = records as readonly PatientReviewRecord[];
    // Both sexes: the patient takes the one with the most visits — said, and changeable below.
    if (distinct(patients.map((p) => p.gender)) > 1) warnings.push({ key: 'mixedSex', tone: 'warning' });
    if (distinct(patients.map((p) => text(p.nationalId))) > 1) warnings.push({ key: 'differentNationalId', tone: 'error' });
    if (distinct(patients.map((p) => day(p.dateOfBirth))) > 1) warnings.push({ key: 'differentBirth', tone: 'warning' });
    if (distinct(patients.map((p) => text(p.phone))) > 1) warnings.push({ key: 'differentPhone', tone: 'neutral' });
  } else {
    const doctors = records as readonly DoctorReviewRecord[];
    if (distinct(doctors.map((d) => text(d.specialty))) > 1) warnings.push({ key: 'differentSpecialty', tone: 'warning' });
    if (distinct(doctors.map((d) => text(d.phone))) > 1) warnings.push({ key: 'differentPhone', tone: 'neutral' });
  }
  return warnings;
}

/**
 * The record a review starts with as the one kept: the one holding the most
 * visits, the oldest on a tie. Only a starting point — and it ticks nothing.
 */
export function suggestedKeep(records: readonly ReviewRecord[]): ReviewRecord | null {
  return (
    [...records].sort(
      (a, b) =>
        (b.holds['visits'] ?? 0) - (a.holds['visits'] ?? 0) ||
        String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')),
    )[0] ?? null
  );
}
