import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/lis.models';
import { ResultFlag } from '../../../core/models/lis.enums';

/**
 * Report templates (API guide section 5.8) and the assembled report payload
 * (section 5.9).
 *
 * There is no server-side PDF generation: `GET /reports/visits/:visitId`
 * returns the report as JSON and the client renders and prints it.
 */

// ----- template ---------------------------------------------------------------

export interface ReportHeaderConfig {
  show: boolean;
  logoUrl?: string | null;
  bgColor: string;
  textColor: string;
  height: number;
  customHtml?: string;
}

export interface ReportFooterConfig {
  show: boolean;
  bgColor: string;
  textColor: string;
  height: number;
  customHtml?: string;
}

export interface ReportBodyConfig {
  showReferenceRange: boolean;
  showFlag: boolean;
  showMethod: boolean;
  showSampleType: boolean;
  showPerformedBy: boolean;
  showVerifiedBy: boolean;
  fontSize: number;
  headerBgColor: string;
  headerTextColor: string;
  altRowColor: string;
  criticalColor: string;
  parameterOrder: ObjectId[];
}

export interface ReportTemplateRow extends SoftDeletable {
  name: LocalizedText;
  isDefault: boolean;
  header: ReportHeaderConfig;
  footer: ReportFooterConfig;
  body: ReportBodyConfig;
  /** Tests this template is bound to; the default covers the rest. */
  tests?: ObjectId[];
}

/**
 * Every sub-object has server defaults, so a minimal create can send `name`
 * alone. All colors are `#RRGGBB`.
 */
export interface ReportTemplatePayload {
  name: LocalizedText;
  isDefault?: boolean;
  header?: Partial<ReportHeaderConfig>;
  footer?: Partial<ReportFooterConfig>;
  body?: Partial<ReportBodyConfig>;
}

/** Design-system defaults for a new template, matching the server's. */
export function defaultTemplateConfig(): {
  header: ReportHeaderConfig;
  footer: ReportFooterConfig;
  body: ReportBodyConfig;
} {
  return {
    header: {
      show: true,
      logoUrl: null,
      bgColor: '#1e3a5f',
      textColor: '#ffffff',
      height: 120,
      customHtml: '',
    },
    footer: {
      show: true,
      bgColor: '#f8fafc',
      textColor: '#64748b',
      height: 60,
      customHtml: '',
    },
    body: {
      showReferenceRange: true,
      showFlag: true,
      showMethod: false,
      showSampleType: false,
      showPerformedBy: true,
      showVerifiedBy: true,
      fontSize: 12,
      headerBgColor: '#1e3a5f',
      headerTextColor: '#ffffff',
      altRowColor: '#f0f4fa',
      criticalColor: '#fff5f5',
      parameterOrder: [],
    },
  };
}

// ----- assembled report -------------------------------------------------------

export interface ReportPatient {
  name: string;
  code: string;
  gender: string;
  dateOfBirth: string;
  phone: string;
  insuranceCard?: string | null;
}

export interface ReportVisit {
  code: string;
  referringDoctor?: string | null;
  createdAt: string;
}

export interface ReportParameter {
  name: string;
  value: string;
  unit?: string | null;
  flag: ResultFlag;
  /**
   * From the result's reference SNAPSHOT — the interval actually applied when
   * the value was flagged, not the parameter's configuration today. That is why
   * a reprint of last year's report still shows last year's interval.
   */
  normalFrom?: number | null;
  normalTo?: number | null;
  /** For text parameters: the values that counted as normal. */
  textOptions?: string[];
  /** Printed instead of a numeric band when the lab configured prose (`< 15`). */
  displayText?: string | null;
}

export interface ReportTest {
  name: string;
  method?: string | null;
  sampleType?: string | null;
  verifiedAt?: string | null;
  verifiedBy?: string | null;
  performedBy?: string | null;
  isAmended: boolean;
  parameters: ReportParameter[];
  /** The template resolved for this test (its own, or the default). */
  template: ReportTemplateRow;
}

export interface VisitReport {
  patient: ReportPatient;
  visit: ReportVisit;
  tests: ReportTest[];
  /**
   * True when printing onto pre-printed letterhead — header and footer are
   * hidden. False (the default) renders everything, for screen and PDF.
   */
  printMode: boolean;
}
