import { LocalizedText, ObjectId } from '../../../core/models/erp.models';

/** The logo's metadata. The bytes come from `GET /company-profile/logo`. */
export interface CompanyLogo {
  fileKey: string;
  fileName: string;
  fileMimeType: string;
  fileSize: number;
  uploadedAt?: string;
}

/**
 * Who the factory is — the letterhead on every printed document.
 *
 * A singleton: `GET /company-profile` creates it empty on the first read, so
 * there is no "not configured yet" state to handle separately from a
 * half-configured one.
 *
 * Every field but the id is optional. A factory part-way through filling this
 * in must still be able to print, and the printed layout omits what is absent
 * rather than leaving a labelled blank.
 */
export interface CompanyProfile {
  _id: ObjectId;
  isSingleton: boolean;
  name?: LocalizedText;
  address?: LocalizedText;
  phone?: string;
  email?: string;
  website?: string;
  /** What makes a printed invoice a TAX invoice. */
  taxNumber?: string;
  commercialRegister?: string;
  logo?: CompanyLogo | null;
  /** Bank details, a thank-you, "goods sold are not returnable" — free text. */
  documentFooter?: LocalizedText;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * What the settings screen sends.
 *
 * `logo` is absent on purpose: bytes do not travel in a JSON body, so it has
 * its own multipart endpoint. Sending it here would be accepted and silently
 * stripped, which is the confusing kind of ignored.
 */
export interface CompanyProfilePayload {
  name?: LocalizedText;
  address?: LocalizedText;
  phone?: string;
  email?: string;
  website?: string;
  taxNumber?: string;
  commercialRegister?: string;
  documentFooter?: LocalizedText;
}
