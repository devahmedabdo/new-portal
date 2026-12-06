import type { ReportLanguage } from '../report-design.models';

/**
 * Everything the printed report says, paints and sets in type of ITS OWN — not
 * the lab's data: the words (labels, sex, specimen, flags) in both languages,
 * the flag letters and colours, the typeface and the date formats. Constants,
 * not translation keys: a report prints in the lab's language whatever the app
 * is showing. Shared by the sheet and the parts it is drawn from.
 */

/**
 * Every word the report prints of its own, in each language a lab may choose.
 * Constants, not translation keys: a report prints in the LAB's language
 * whatever language the app happens to be showing.
 */
export const LABELS: Record<ReportLanguage, Record<
  | 'patient'
  | 'patientCode'
  | 'visitCode'
  | 'date'
  | 'sex'
  | 'age'
  | 'referringDoctor'
  /** What "Referred by" says for a visit no doctor referred: the patient came on their own. */
  | 'noReferral'
  | 'insuranceCard'
  | 'test'
  | 'result'
  | 'unit'
  | 'range'
  | 'flag'
  | 'performedBy'
  | 'verifiedBy'
  | 'specimen'
  | 'method'
  | 'images'
  | 'histograms'
  | 'comments'
  | 'relative'
  | 'absolute'
  | 'previous'
  | 'trend'
  | 'today'
  /** Under the QR beside the patient block: what scanning it opens. */
  | 'resultsOnline',
  string
>> = {
  en: {
    patient: 'Patient',
    patientCode: 'Patient ID',
    visitCode: 'Visit No.',
    date: 'Date',
    sex: 'Sex',
    age: 'Age',
    referringDoctor: 'Referred by',
    noReferral: 'OP',
    insuranceCard: 'Insurance card',
    test: 'Test',
    result: 'Result',
    unit: 'Unit',
    // Short: the column is narrow, and the full words pushed the header onto two lines.
    range: 'Ref. range',
    flag: 'Flag',
    performedBy: 'Performed by',
    verifiedBy: 'Verified by',
    specimen: 'Specimen',
    method: 'Method',
    images: 'Images',
    histograms: 'Histograms',
    comments: 'Comments',
    // The two halves of a paired reading (`ReportParameter.absolute`).
    relative: 'Relative',
    absolute: 'Absolute',
    previous: 'Previous',
    trend: 'Trend',
    today: 'Today',
    resultsOnline: 'Your results online',
  },
  ar: {
    patient: 'المريض',
    patientCode: 'رقم المريض',
    visitCode: 'رقم الزيارة',
    date: 'التاريخ',
    sex: 'النوع',
    age: 'العمر',
    referringDoctor: 'الطبيب المحوِّل',
    // As the lab writes it on its forms: OP, in either language.
    noReferral: 'OP',
    insuranceCard: 'بطاقة التأمين',
    test: 'التحليل',
    result: 'النتيجة',
    unit: 'الوحدة',
    range: 'المدى المرجعي',
    flag: 'العلامة',
    performedBy: 'أجراه',
    verifiedBy: 'اعتمده',
    specimen: 'العينة',
    method: 'الطريقة',
    images: 'الصور',
    histograms: 'الهيستوجرام',
    comments: 'ملاحظات',
    relative: 'نسبي',
    absolute: 'مطلق',
    previous: 'السابق',
    trend: 'الاتجاه',
    today: 'اليوم',
    resultsOnline: 'نتائجك أونلاين',
  },
};

/** The patient's sex in the report's language; an unknown value prints as stored. */
export function sexWord(language: ReportLanguage, gender: string): string {
  return SEX[language][gender] ?? gender;
}

export const SEX: Record<ReportLanguage, Record<string, string>> = {
  en: { male: 'Male', female: 'Female' },
  ar: { male: 'ذكر', female: 'أنثى' },
};

export const SAMPLE_TYPE: Record<ReportLanguage, Record<string, string>> = {
  en: {
    blood: 'Blood',
    urine: 'Urine',
    stool: 'Stool',
    culture: 'Culture',
    swab: 'Swab',
    other: 'Other',
  },
  ar: {
    blood: 'دم',
    urine: 'بول',
    stool: 'براز',
    culture: 'مزرعة',
    swab: 'مسحة',
    other: 'أخرى',
  },
};

/** The lab convention: letters for numeric flags, in every language… */
export const FLAG_LETTERS: Record<string, string> = {
  normal: '',
  low: 'L',
  high: 'H',
  critical_low: 'LL',
  critical_high: 'HH',
};

/** …and words for the qualitative ones, in the report's. */
export const FLAG_WORDS: Record<ReportLanguage, Record<string, string>> = {
  en: { positive: 'Positive', negative: 'Negative' },
  ar: { positive: 'إيجابي', negative: 'سلبي' },
};

export const FLAG_COLOUR: Record<string, string> = {
  low: '#1d4ed8',
  high: '#b91c1c',
  critical_low: '#6d28d9',
  critical_high: '#6d28d9',
  positive: '#b91c1c',
  negative: '#15803d',
};

/**
 * The face the report prints in — the app's own, in both languages.
 *
 * It used to lead with Segoe UI for an English report, so a laboratory saw one
 * typeface on screen and a different one on the paper it handed the patient.
 * Noto Kufi Arabic covers Latin as well as Arabic, and it is the face the
 * apps load and the only one a print job is certain to have: printing happens
 * from this browser, with this stylesheet, so anything else is a guess about
 * the machine.
 *
 * The fallbacks stay for a document opened somewhere the font never loaded.
 */
export const APP_FONT = "'Noto Kufi Arabic Variable', 'Segoe UI', Roboto, Arial, sans-serif";

export const FONTS: Record<ReportLanguage, string> = {
  en: APP_FONT,
  ar: APP_FONT,
};

/** Numeric in Arabic: the month names the date pipe is given here are English. */
export const DATE_FORMATS: Record<ReportLanguage, { date: string; dateTime: string }> = {
  en: { date: 'dd MMM yyyy', dateTime: 'dd MMM yyyy, HH:mm' },
  ar: { date: 'dd/MM/yyyy', dateTime: 'dd/MM/yyyy, HH:mm' },
};

/** A size and a weight as inline style — each left out where nothing was chosen. */
export function textStyle(fontSize: number, bold: boolean): Record<string, string> {
  const style: Record<string, string> = {};
  if (fontSize > 0) style['font-size'] = `${fontSize}px`;
  if (bold) style['font-weight'] = '700';
  return style;
}

export const isCritical = (flag: string | null | undefined): boolean =>
  flag === 'critical_low' || flag === 'critical_high';
