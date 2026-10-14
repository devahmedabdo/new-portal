import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/lis.models';
import { BloodGroup, Gender } from '../../../core/models/lis.enums';

/**
 * A patient record (API guide section 5.1). `code` is generated server-side —
 * omit it and the backend fills in `P-00001`.
 *
 * `name` is a PLAIN STRING, not a bilingual pair: a person's name is a proper
 * noun, not translatable content. The same is true of an insurance company's.
 * Everything else in the LIS that carries a human-readable name — categories,
 * tests, roles, price lists — stays `{ ar, en }`.
 */
export interface PatientRow extends SoftDeletable {
  code: string;
  name: string;
  gender: Gender;
  /** ISO date. */
  dateOfBirth: string;
  phone: string;
  nationalId?: string | null;
  bloodGroup?: BloodGroup | null;
  insuranceCompany?: ObjectId | { _id: ObjectId; name: string } | null;
  insuranceCardNumber?: string | null;
  notes?: string | null;
}

/** Create/update body. Every field is optional on PATCH. */
export interface PatientPayload {
  name: string;
  gender: Gender;
  dateOfBirth: string;
  phone: string;
  nationalId?: string | null;
  bloodGroup?: BloodGroup | null;
  insuranceCompany?: ObjectId | null;
  insuranceCardNumber?: string | null;
  notes?: string | null;
}

/** Age in whole years, for the reference range that applies to a result. */
export function patientAge(dateOfBirth: string | null | undefined): number | null {
  if (!dateOfBirth) return null;
  const born = new Date(dateOfBirth);
  if (Number.isNaN(born.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  const monthDelta = now.getMonth() - born.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && now.getDate() < born.getDate())) age--;
  return age;
}

/** The insurance company id, whether the row embeds the record or just the id. */
export function insuranceCompanyId(patient: PatientRow | null): ObjectId | null {
  const value = patient?.insuranceCompany;
  if (!value) return null;
  return typeof value === 'string' ? value : value._id;
}
