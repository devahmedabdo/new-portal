import { Letterhead, ReportCulture, ReportHistogram, ReportLab, ReportParameter, ReportTest, VisitReport } from '../report-design.models';
import { SAMPLE_LAB_LOGO } from './sample-logo';

/**
 * A picture drawn in the file rather than fetched — a preview has to work with
 * no network, no uploads and no laboratory, and these stand in for the logo,
 * stamp and QR a real laboratory uploads to its profile.
 */
const svg = (viewBox: string, body: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${body}</svg>`,
  )}`;

/** A made-up laboratory, for previewing a design where no lab profile can be read. */
export const SAMPLE_LAB: ReportLab = {
  name: 'Sample Medical Laboratory',
  nameAr: 'معمل تجريبي للتحاليل الطبية',
  phone: '+20 2 0000 0000',
  whatsapp: '+20 100 000 0000',
  email: 'lab@example.com',
  website: 'www.example.com',
  address: '1 Sample Street, Cairo',
  licenseNumber: '0000',
  accreditation: 'ISO 15189',
  reportFooterNote: 'Results relate only to the sample received.',
  signatures: [
    { name: 'Dr. Sample Name', title: 'Laboratory Director', mode: 'text', text: 'Dr. Sample Name' },
  ],
};

/**
 * The same made-up laboratory with EVERY field a letterhead can print filled
 * in — the pictures a laboratory uploads (a logo, a stamp) and the fields it
 * adds to its profile itself (a commercial register number, a QR code).
 *
 * It exists for the PORTAL, which designs letterheads for laboratories it is
 * not one of: there is no profile to read there, so a logo element previewed as
 * a blank space, a stamp as nothing, and `customField` was not even offered —
 * the designer hides that element type when it is given no fields to name. An
 * operator cannot judge a header whose most prominent element is invisible.
 *
 * Only the preview is made up. What a laboratory prints is its own profile, and
 * `customField` elements are matched by KEY, so the keys here are the ordinary
 * ones (`cr`, `qr`) rather than anything this file invents.
 */
export const PLATFORM_SAMPLE_LAB: ReportLab = {
  ...SAMPLE_LAB,
  taxNumber: '000-000-000',
  // A real mark rather than a drawn placeholder: a logo is judged by its
  // proportions beside the lab's name, and a rectangle with a word in it does
  // not have any. See `sample-logo.ts`.
  logo: SAMPLE_LAB_LOGO,
  stamp: svg(
    '0 0 96 96',
    '<circle cx="48" cy="48" r="44" fill="none" stroke="#1e3a5f" stroke-width="3"/>' +
      '<circle cx="48" cy="48" r="36" fill="none" stroke="#1e3a5f" stroke-width="1"/>' +
      '<text x="48" y="44" font-family="Arial" font-size="12" fill="#1e3a5f" text-anchor="middle">SAMPLE</text>' +
      '<text x="48" y="60" font-family="Arial" font-size="9" fill="#1e3a5f" text-anchor="middle">LAB STAMP</text>',
  ),
  customFields: [
    { key: 'cr', label: 'C.R.', kind: 'text', text: '123456' },
    {
      key: 'qr',
      label: 'QR',
      kind: 'image',
      image: svg(
        '0 0 64 64',
        '<rect width="64" height="64" fill="#ffffff"/>' +
          '<g fill="#111827">' +
          '<rect x="4" y="4" width="18" height="18"/><rect x="42" y="4" width="18" height="18"/>' +
          '<rect x="4" y="42" width="18" height="18"/>' +
          '<rect x="28" y="10" width="6" height="6"/><rect x="28" y="28" width="6" height="6"/>' +
          '<rect x="40" y="34" width="6" height="6"/><rect x="52" y="46" width="6" height="6"/>' +
          '<rect x="34" y="52" width="6" height="6"/>' +
          '</g>' +
          '<g fill="#ffffff"><rect x="9" y="9" width="8" height="8"/><rect x="47" y="9" width="8" height="8"/>' +
          '<rect x="9" y="47" width="8" height="8"/></g>',
      ),
    },
  ],
};

/**
 * The made-up profile fields a designer with no laboratory behind it can offer
 * — what the portal passes to `<lab-letterhead-designer [customFields]>`.
 *
 * Without it the designer drops the `customField` element type entirely, which
 * is how a platform design could not place a QR code at all.
 */
export const PLATFORM_SAMPLE_CUSTOM_FIELDS = (PLATFORM_SAMPLE_LAB.customFields ?? []).map(
  ({ key, label, kind }) => ({ key, label, kind }),
);

/** The parts of a lab profile a report prints — the dashboard's `LabProfile` fits it. */
export interface ReportLabProfile {
  name?: { ar?: string | null; en?: string | null } | null;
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
  customFields?: {
    key: string;
    label: string;
    kind: 'text' | 'image';
    text?: string | null;
    image?: string | null;
  }[] | null;
  signatures?: {
    name: string;
    title?: string | null;
    mode: 'image' | 'text';
    image?: string | null;
    text?: string | null;
    showOnReport?: boolean;
  }[] | null;
}

/**
 * The lab profile as a report prints it: the English name (Arabic when there is
 * none), and only the signatures marked to show — the same reading the API's
 * report makes of the same record.
 */
export function labForPreview(profile: ReportLabProfile): ReportLab {
  const text = (value: string | null | undefined) => value?.trim() || null;
  return {
    name: text(profile.name?.en) ?? text(profile.name?.ar) ?? '',
    nameAr: text(profile.name?.ar),
    logo: text(profile.logo),
    stamp: text(profile.stamp),
    phone: text(profile.phone),
    whatsapp: text(profile.whatsapp),
    email: text(profile.email),
    website: text(profile.website),
    address: text(profile.address),
    licenseNumber: text(profile.licenseNumber),
    taxNumber: text(profile.taxNumber),
    accreditation: text(profile.accreditation),
    reportFooterNote: text(profile.reportFooterNote),
    customFields: (profile.customFields ?? []).map((field) => ({
      key: field.key,
      label: field.label,
      kind: field.kind,
      text: field.kind === 'text' ? text(field.text) : null,
      image: field.kind === 'image' ? text(field.image) : null,
    })),
    signatures: (profile.signatures ?? [])
      .filter((signature) => signature.showOnReport !== false)
      .map((signature) => ({
        name: signature.name,
        title: text(signature.title),
        mode: signature.mode,
        image: signature.mode === 'image' ? text(signature.image) : null,
        text: signature.mode === 'text' ? text(signature.text) : null,
      })),
  };
}

/**
 * A made-up report for previews — never a patient's. English, like every
 * printed report.
 *
 * The intervals are the adult-female CBC intervals the platform catalogue
 * ships, so every flag agrees with its interval. The values are picked to show
 * each row style a template colours: normal, low, critical, and a qualitative
 * answer. Two CBC rows carry a report key and two do not, and Virology holds two
 * tests, so a preview shows both a key and a name, and one heading over several
 * tests.
 *
 * `tests` replaces the made-up analyses with real ones — what a template bound
 * to particular analyses will actually print. See `previewTest()`.
 */
export function sampleReport(
  lab?: ReportLab | null,
  letterhead?: Letterhead | null,
  tests?: readonly ReportTest[] | null,
): VisitReport {
  const verifiedAt = new Date().toISOString();
  if (tests?.length) {
    const canned = sampleReport(lab, letterhead);
    return { ...canned, tests: [...tests] };
  }
  return {
    patient: {
      name: 'Sample Patient',
      code: 'P-0001',
      gender: 'female',
      dateOfBirth: '1990-05-14',
      phone: '01000000000',
    },
    visit: { code: 'V-0001', referringDoctor: 'Dr. Sample Doctor', createdAt: verifiedAt },
    lab: lab ?? SAMPLE_LAB,
    letterhead: letterhead ?? null,
    tests: [
      {
        name: 'Complete Blood Count',
        category: 'Haematology',
        sampleType: 'blood',
        method: 'Automated analyser',
        verifiedAt,
        verifiedBy: 'supervisor',
        performedBy: 'technician',
        isAmended: false,
        template: null,
        // Here to show the note under an analysis: it answers to no column and
        // prints across the whole width.
        comment: 'Mild normocytic normochromic anaemia; a reticulocyte count is recommended.',
        // What the analysis said of its own numbers, from the rules the lab set
        // on it — worked out when the result was verified, not at print time.
        interpretations: [
          {
            title: 'Thrombocytopenia',
            text: 'Thrombocytopenia is present. Correlation with previous platelet counts and clinical findings is recommended.',
          },
        ],
        parameters: [
          { name: 'Haemoglobin', value: '11.4', unit: 'g/dL', flag: 'low', normalFrom: 12.1, normalTo: 15.0 },
          { name: 'White Blood Cells', reportKey: 'WBCs', value: '7.20', unit: '10^3/µL', flag: 'normal', normalFrom: 3.3, normalTo: 10.7 },
          { name: 'Platelets', reportKey: 'PLT', value: '18', unit: '10^3/µL', flag: 'critical_low', normalFrom: 150, normalTo: 400 },
          { name: 'Mean Corpuscular Volume', value: '84.2', unit: 'fL', flag: 'normal', normalFrom: 79.5, normalTo: 100.4 },
        ],
      },
      {
        name: 'HBs Antigen',
        category: 'Virology',
        sampleType: 'blood',
        verifiedAt,
        verifiedBy: 'supervisor',
        performedBy: 'technician',
        isAmended: false,
        template: null,
        parameters: [
          { name: 'HBs Ag', value: 'Negative', unit: '', flag: 'negative', textOptions: ['negative'], displayText: 'Negative' },
        ],
      },
      {
        name: 'HCV Antibody',
        category: 'Virology',
        sampleType: 'blood',
        verifiedAt,
        verifiedBy: 'supervisor',
        performedBy: 'technician',
        isAmended: false,
        template: null,
        parameters: [
          { name: 'HCV Ab', value: 'Negative', unit: '', flag: 'negative', textOptions: ['negative'], displayText: 'Negative' },
        ],
      },
      {
        // Here to show section headings. Values only — no intervals, so the
        // preview claims nothing about what is normal for a urine sample.
        name: 'Urine Analysis',
        category: 'Urinalysis',
        sampleType: 'urine',
        verifiedAt,
        verifiedBy: 'supervisor',
        performedBy: 'technician',
        isAmended: false,
        template: null,
        parameters: [
          { name: 'Colour', value: 'Yellow', unit: '', flag: 'normal', section: 'Physical examination' },
          { name: 'Appearance', value: 'Clear', unit: '', flag: 'normal', section: 'Physical examination' },
          { name: 'pH', value: '6.0', unit: '', flag: 'normal', section: 'Chemical examination' },
          { name: 'Specific gravity', value: '1.020', unit: '', flag: 'normal', section: 'Chemical examination' },
          { name: 'Pus cells', value: '2-4', unit: '/HPF', flag: 'normal', section: 'Microscopic examination' },
        ],
      },
    ],
  };
}

// ----- a preview over the laboratory's own analyses ---------------------------

/** A name the catalogue may hold in one language or in a pair. */
export type PreviewText = string | { ar?: string | null; en?: string | null } | null | undefined;

/** A heading a test's columns print under, as the catalogue stores it. */
export interface PreviewTestSection {
  _id: string;
  name: string;
}

/** One reference interval of a column — whichever profile it was set for. */
export interface PreviewTestReference {
  normalFrom?: number | null;
  normalTo?: number | null;
  criticalLow?: number | null;
  criticalHigh?: number | null;
  textOptions?: string[];
  displayText?: string | null;
}

/** The parts of an analysis's column a preview draws. */
export interface PreviewTestParameter {
  name: string;
  /** Its code — what a written report's `{{HGB}}` names it by. */
  code?: string | null;
  /** This row's own master id, which a pairing names. */
  parameter?: string | null;
  /** The master id of the row this one is the absolute count of. */
  absoluteOf?: string | null;
  reportKey?: string | null;
  unit?: string | null;
  valueType?: string | null;
  decimals?: number | null;
  entryMin?: number | null;
  entryMax?: number | null;
  options?: string[];
  references?: PreviewTestReference[] | null;
  /** The `_id` of the section it prints under. */
  section?: string | null;
  visible?: boolean;
}

/**
 * The parts of an analysis a preview draws — the dashboard's
 * `TestDefinitionRow` and the portal's platform test both fit it.
 */
export interface PreviewTestDefinition {
  name: string;
  /**
   * Populated on read; a bare id carries no name to print. A category names
   * itself in one language on the lab side and in a pair on the platform's.
   */
  category?: string | { name?: PreviewText } | null;
  method?: PreviewText;
  sampleType?: string | null;
  reportComment?: string | null;
  sections?: PreviewTestSection[] | null;
  parameters?: PreviewTestParameter[] | null;
  /** A culture: the preview draws a sample growth and sensitivities, as a culture prints. */
  isCulture?: boolean | null;
  /** Printed on a page of its own: the preview breaks the page as the report does. */
  fullPage?: boolean | null;
}

/** English first, then Arabic — the same reading a printed report makes. */
function preferEnglish(value: PreviewText): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value.trim() || null;
  return value.en?.trim() || value.ar?.trim() || null;
}

/** A number as this column reports it: its own decimals, or a sensible few. */
function figure(value: number, decimals: number | null | undefined): string {
  const places = decimals ?? (Math.abs(value) < 10 ? 1 : 0);
  return value.toFixed(Math.max(0, Math.min(6, places)));
}

/** The first interval that says anything — a column may carry one per profile. */
function usableReference(parameter: PreviewTestParameter): PreviewTestReference | null {
  const references = parameter.references ?? [];
  return (
    references.find(
      (reference) =>
        reference.normalFrom != null ||
        reference.normalTo != null ||
        (reference.textOptions?.length ?? 0) > 0 ||
        !!reference.displayText,
    ) ??
    references[0] ??
    null
  );
}

/** Whether a column answers in words rather than numbers. */
function qualitative(parameter: PreviewTestParameter, reference: PreviewTestReference | null): boolean {
  if (parameter.valueType === 'numeric' || parameter.valueType === 'ratio') return false;
  return (
    parameter.valueType === 'text' ||
    parameter.valueType === 'boolean' ||
    (parameter.options?.length ?? 0) > 0 ||
    (reference?.textOptions?.length ?? 0) > 0
  );
}

/**
 * A sample reading for one column, and what it would be flagged.
 *
 * Numbers are DERIVED from the column's own interval, so every value sits where
 * the laboratory's own configuration says it should. `abnormal` asks for one
 * outside the band: a design is chosen for how an abnormal result looks, and a
 * preview where every row is normal shows none of that.
 */
function sampleReading(
  parameter: PreviewTestParameter,
  abnormal: 'low' | 'critical_high' | null,
): Pick<ReportParameter, 'value' | 'flag' | 'normalFrom' | 'normalTo' | 'textOptions' | 'displayText'> {
  const reference = usableReference(parameter);
  const band = {
    normalFrom: reference?.normalFrom ?? null,
    normalTo: reference?.normalTo ?? null,
    textOptions: reference?.textOptions ?? undefined,
    displayText: reference?.displayText ?? null,
  };

  if (qualitative(parameter, reference)) {
    const answer = reference?.textOptions?.[0] ?? parameter.options?.[0] ?? 'Negative';
    const word = answer.toLowerCase();
    // `negative` / `positive` are flags in their own right, and print as words.
    const flag = word === 'negative' || word === 'positive' ? word : 'normal';
    return { ...band, value: answer.charAt(0).toUpperCase() + answer.slice(1), flag };
  }

  const { normalFrom: from, normalTo: to } = band;
  if (from != null && to != null) {
    const span = Math.abs(to - from) || Math.abs(to) || 1;
    if (abnormal === 'low') return { ...band, value: figure(from - span * 0.2, parameter.decimals), flag: 'low' };
    if (abnormal === 'critical_high') {
      const high = reference?.criticalHigh ?? to + span * 0.8;
      return { ...band, value: figure(high, parameter.decimals), flag: 'critical_high' };
    }
    return { ...band, value: figure((from + to) / 2, parameter.decimals), flag: 'normal' };
  }

  // Half a band, or none: the entry bounds are the next best guide, and a
  // column configured with neither prints a dash rather than an invented number.
  if (from != null) return { ...band, value: figure(from * 1.1, parameter.decimals), flag: 'normal' };
  if (to != null) return { ...band, value: figure(to * 0.8, parameter.decimals), flag: 'normal' };
  const { entryMin: min, entryMax: max } = parameter;
  if (min != null && max != null) return { ...band, value: figure((min + max) / 2, parameter.decimals), flag: 'normal' };
  return { ...band, value: '—', flag: 'normal' };
}

/**
 * Columns in print order, with each section's rows together.
 *
 * The sheet starts a heading wherever `section` changes, so the rows under one
 * heading must arrive together — which is what the API's own report does.
 * Within a section the laboratory's order is kept untouched.
 */
function orderedParameters(definition: PreviewTestDefinition): PreviewTestParameter[] {
  const parameters = (definition.parameters ?? []).filter((parameter) => parameter.visible !== false);
  const order = new Map<string, number>();
  for (const parameter of parameters) {
    const key = parameter.section ?? '';
    if (!order.has(key)) order.set(key, order.size);
  }
  return parameters
    .map((parameter, index) => ({ parameter, index }))
    .sort((a, b) => {
      const bucket = order.get(a.parameter.section ?? '')! - order.get(b.parameter.section ?? '')!;
      return bucket || a.index - b.index;
    })
    .map((entry) => entry.parameter);
}

/**
 * One of the laboratory's own analyses as a report row — for previewing a
 * template over the analyses it is bound to, rather than a made-up blood count.
 *
 * Everything printed about the analysis is real: its name, its category, its
 * columns with their units, sections and intervals, and the note result entry
 * starts from. Only the readings are invented, and they are derived from each
 * column's own interval — see `sampleReading()`.
 */
/**
 * A culture to preview a design with: one organism, with something under each
 * answer and an MIC, so every part of the layout is on screen.
 */
export const SAMPLE_CULTURE: ReportCulture = {
  growth: 'growth',
  isolates: [
    {
      organism: { code: 'ECOLI', name: 'Escherichia coli' },
      count: '>100,000 CFU/mL',
      antibiotics: [
        { name: 'Nitrofurantoin', result: 'S' },
        { name: 'Fosfomycin', result: 'S' },
        { name: 'Amikacin', result: 'S' },
        { name: 'Meropenem', result: 'S' },
        { name: 'Cefuroxime', result: 'I' },
        { name: 'Ampicillin', result: 'R' },
        { name: 'Ciprofloxacin', result: 'R', mic: '>4' },
        { name: 'Trimethoprim/Sulfamethoxazole', result: 'R' },
      ],
    },
  ],
};

/** A curve over 256 channels: humps at `peaks`, each `[centre, width, height]` — as `desktop/tools/simulate.js` draws one. */
function sampleCurve(peaks: [number, number, number][]): number[] {
  return Array.from({ length: 256 }, (_, x) =>
    Math.min(255, Math.round(peaks.reduce((sum, [c, w, h]) => sum + h * Math.exp(-((x - c) ** 2) / (2 * w * w)), 0))),
  );
}

/** A cell counter's three histograms, for a preview — a blood count's design is judged with them in place. */
export const SAMPLE_HISTOGRAMS: ReportHistogram[] = [
  { kind: 'wbc', points: sampleCurve([[28, 9, 150], [70, 10, 40], [118, 22, 200]]), lines: [10, 40, 58, 162] },
  { kind: 'rbc', points: sampleCurve([[88, 16, 230]]), lines: [33, 152] },
  { kind: 'plt', points: sampleCurve([[22, 12, 210], [60, 30, 30]]), lines: [6, 192] },
];

/** Whether an analysis is a cell count: two of WBC, RBC and PLT among its readings, by code, report key or name. */
function isCellCount(parameters: PreviewTestParameter[]): boolean {
  const kinds: [string, RegExp][] = [
    ['WBC', /white (blood )?cells?|leu[ck]ocytes?/i],
    ['RBC', /red (blood )?cells?|erythrocytes?/i],
    ['PLT', /platelets?|thrombocytes?/i],
  ];
  const named = (parameter: PreviewTestParameter, code: string, name: RegExp) =>
    (parameter.code ?? '').toUpperCase() === code || (parameter.reportKey ?? '').toUpperCase() === code || name.test(parameter.name);
  return kinds.filter(([code, name]) => parameters.some((parameter) => named(parameter, code, name))).length >= 2;
}

export function previewTest(definition: PreviewTestDefinition): ReportTest {
  const verifiedAt = new Date().toISOString();
  const sections = new Map((definition.sections ?? []).map((section) => [section._id, section.name]));
  const parameters = orderedParameters(definition);

  return {
    name: definition.name,
    category: typeof definition.category === 'string' ? null : preferEnglish(definition.category?.name),
    method: preferEnglish(definition.method),
    sampleType: definition.sampleType ?? null,
    verifiedAt,
    verifiedBy: 'supervisor',
    performedBy: 'technician',
    isAmended: false,
    template: null,
    comment: definition.reportComment?.trim() || null,
    ...(definition.isCulture ? { culture: SAMPLE_CULTURE } : {}),
    ...(definition.fullPage ? { fullPage: true } : {}),
    ...(isCellCount(parameters) ? { histograms: SAMPLE_HISTOGRAMS } : {}),
    parameters: pairUp(
      parameters.map((parameter, index) => ({
        name: parameter.name,
        code: parameter.code ?? null,
        reportKey: parameter.reportKey ?? null,
        unit: parameter.unit ?? null,
        section: (parameter.section && sections.get(parameter.section)) || null,
        // The second row reads low and the fourth critically high, so a design
        // is judged with its abnormal and critical colours on screen.
        ...sampleReading(parameter, index === 1 ? 'low' : index === 3 ? 'critical_high' : null),
      })),
      parameters,
    ),
  };
}

/**
 * Folds each paired reading into the row it belongs to, exactly as the API's
 * own report does — so a design is previewed over the rows it will really
 * print, and a differential shows as six rows rather than twelve.
 *
 * A pairing whose own row is not here is left as an ordinary row: the preview
 * must not quietly lose a column the analysis measures.
 */
function pairUp(rows: ReportParameter[], source: PreviewTestParameter[]): ReportParameter[] {
  const indexByMaster = new Map<string, number>();
  source.forEach((parameter, index) => {
    if (parameter.parameter) indexByMaster.set(String(parameter.parameter), index);
  });

  const folded = new Set<number>();
  source.forEach((parameter, index) => {
    if (!parameter.absoluteOf) return;
    const host = indexByMaster.get(String(parameter.absoluteOf));
    if (host === undefined || host === index) return;

    rows[host].absolute = {
      name: rows[index].name,
      value: rows[index].value,
      unit: rows[index].unit,
      flag: rows[index].flag,
      normalFrom: rows[index].normalFrom,
      normalTo: rows[index].normalTo,
      textOptions: rows[index].textOptions,
      displayText: rows[index].displayText,
    };
    folded.add(index);
  });

  return rows.filter((_, index) => !folded.has(index));
}
