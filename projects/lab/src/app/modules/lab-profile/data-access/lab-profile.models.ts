import { LocalizedText, ObjectId } from '../../../core/models/lis.models';

/**
 * The laboratory's own identity (`/lab-profile`) — what its reports print about
 * the lab. One document per lab: the tenant record, addressed by the session.
 */

export type SignatureMode = 'image' | 'text';

/** Someone who signs the lab's reports: a scanned signature, or a typed line. */
export interface LabSignature {
  _id?: ObjectId;
  name: string;
  title?: string | null;
  mode: SignatureMode;
  /** `data:image/…` or https URL — required when `mode` is `image`. */
  image?: string | null;
  /** The typed signature line when `mode` is `text`. */
  text?: string | null;
  showOnReport: boolean;
}

export type CustomFieldKind = 'text' | 'image';

/**
 * A detail the lab adds to its profile itself — a commercial register number, a
 * QR code, an accreditation badge — for its letterhead to print wherever the
 * letterhead designer places it. `key` is what the letterhead names it by, so
 * renaming the label keeps every letterhead that prints it.
 */
export interface LabCustomField {
  key: string;
  label: string;
  kind: CustomFieldKind;
  /** The value when `kind` is `text`. */
  text?: string | null;
  /** `data:image/…` or https URL — required when `kind` is `image`. */
  image?: string | null;
}

export interface LabProfile {
  _id: ObjectId;
  /** The report prints the English name, falling back to Arabic. */
  name: LocalizedText;
  /** The login identifier — read-only. */
  code: string;
  logo?: string | null;
  stamp?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  website?: string | null;
  address?: string | null;
  licenseNumber?: string | null;
  taxNumber?: string | null;
  accreditation?: string | null;
  reportFooterNote?: string | null;
  signatures: LabSignature[];
  /** Absent from an API older than the lab's own fields. */
  customFields?: LabCustomField[];
}

/**
 * `PATCH /lab-profile` — partial. `''` REMOVES an optional field (null is
 * stripped before validation and does nothing). `signatures` and
 * `customFields`, when sent, each replace the whole list.
 */
export type LabProfilePayload = Partial<Omit<LabProfile, '_id' | 'code'>>;

/** At most four people sign a report. */
export const MAX_SIGNATURES = 4;

/** At most twenty fields of the lab's own. */
export const MAX_CUSTOM_FIELDS = 20;

/**
 * A new field's key — lowercase letters and digits, as the API requires. Not
 * `crypto.randomUUID()`: that exists only in a secure context, and the dashboard
 * is opened over plain http from other devices on the LAN.
 */
export function newCustomFieldKey(): string {
  return `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
