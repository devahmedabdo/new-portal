/**
 * The look of a laboratory's result report, and the report data it is drawn
 * over — one definition for the dashboard (a lab's letterhead, templates and
 * visit reports) and the portal (the platform's ready designs), so both draw
 * exactly the same page. Mirrors `libs/shared/src/labs/report-design` on the API.
 *
 * Two halves:
 *  - the LETTERHEAD — the header and footer — belongs to the lab and is shared
 *    by every template it has;
 *  - a TEMPLATE decides whether the header and footer print at all, and owns the
 *    body (the result tables), the page (paper, margins) and printing.
 */

// ----- template: header/footer switches, body, page, print ----------------------

/** Whether a template prints the letterhead's header. The block itself is the letterhead's. */
export interface ReportHeaderConfig {
  show: boolean;
}

/** Whether a template prints the letterhead's footer. */
export interface ReportFooterConfig {
  show: boolean;
}

export interface ReportBodyConfig {
  /**
   * The unit column, and the unit after a value in the other arranged layouts.
   * On by default, which is how every report printed before this switch existed.
   * A written report (`custom`) prints `{{CODE.unit}}` wherever it was typed.
   */
  showUnit: boolean;
  showReferenceRange: boolean;
  showFlag: boolean;
  showMethod: boolean;
  showSampleType: boolean;
  showPerformedBy: boolean;
  showVerifiedBy: boolean;
  /** The note saved with a result, printed under the analysis across the full width. */
  showComment: boolean;
  /** The lab profile's signatures under the results. */
  showSignatures: boolean;
  /** The lab profile's stamp beside them. */
  showStamp: boolean;
  /**
   * A test that measures one value prints as one row under the test's name,
   * rather than the name over a row naming the same thing again.
   */
  singleValueOneRow: boolean;
  /**
   * How a culture's sensitivities print — see `ReportCultureLayout`. `panels`
   * by default: what a doctor reads a culture FOR is which drugs will work.
   */
  cultureLayout: ReportCultureLayout;
  /** A culture's MICs beside the answers, where the bench measured one. */
  cultureMic: boolean;
  /**
   * How the ANALYSIS'S OWN NAME prints over its results — the line that reads
   * "Complete Blood Count" above the table.
   *
   * The analyses printed on a page of their own (`ReportTest.fullPage`) — a
   * blood count, a urine analysis, a lipid profile, a stool examination — are
   * the ones whose name is the heading OF that page rather than a label on a row. Px; 0 prints it at the results' own size,
   * which is how it printed before this existed.
   */
  testNameFontSize: number;
  testNameAlign: ReportAlign;
  /**
   * A heading may be set in italics, underlined, or both — on the analysis's
   * name, on the category over its table, and on the headings inside a test.
   * Mirrors the API, which keeps the three apart for the same reason the sizes
   * are apart: a laboratory underlines the category and italicises nothing.
   */
  testNameItalic: boolean;
  testNameUnderline: boolean;
  /**
   * What the heading OVER a results table says: the category the analyses
   * belong to, or the analysis's own name.
   *
   * `test` is for the analyses that take a page of their own. "Haematology"
   * over a page holding nothing but a blood count says less than "Complete
   * Blood Count" does, and printing both puts the same page's title on it
   * twice — so this heading takes the name and the name row is dropped.
   *
   * It also DIVIDES: a heading naming one analysis cannot stand over two, so
   * each gets a table of its own. With `category`, consecutive analyses of one
   * category share a table, which is how a report of eight small tests stays a
   * page rather than eight.
   */
  tableHeading: ReportTableHeading;
  /**
   * How an analysis arranges its READINGS — a table, two columns, or sentences.
   *
   * `table` is the report as it has always printed, and it is right for the
   * hundreds of analyses that are a list of numbers. The others exist because
   * some are not: a urine strip of twenty short answers reads as two columns,
   * and a microbiology or histopathology report reads as sentences rather than
   * as a table with three empty columns down the right.
   *
   * It changes ONLY the readings. The analysis's name, its section headings,
   * its note, its interpretation and its pictures print around them exactly as
   * they did — which is what makes this a setting rather than a renderer.
   */
  layout: ReportBodyLayout;
  /**
   * The row naming the columns — Test, Result, Unit, Reference range, Flag.
   *
   * Off for an analysis that does not print AS a table: a written report under
   * a header naming five columns that are not there reads as a mistake, not as
   * a heading.
   */
  showColumnHeader: boolean;
  /**
   * The analysis's report as the laboratory WROTE it — used by `custom`.
   *
   * Rich text with placeholders the print fills in: `{{MCV}}` is that reading's
   * value, `{{MCV.unit}}` its unit, `{{MCV.range}}` the interval it was flagged
   * against. See `fillReportContent` for the whole list and for what an unknown
   * placeholder does.
   */
  customContent: string;
  /** Px between a table's column header and its first row; repeats with the header. */
  headerGap: number;
  /** A line under every value row. */
  rowBorder: boolean;
  rowBorderStyle: ReportBorderStyle;
  rowBorderColor: string;
  /**
   * A frame round every VALUE — the boxes of a printed form, which many
   * laboratories' paper reports have always had. In the table and in the two
   * other arranged layouts; a WRITTEN report (`custom`) draws its own boxes in
   * its HTML, where it can put them exactly.
   */
  valueBorder: boolean;
  valueBorderStyle: ReportBorderStyle;
  valueBorderColor: string;
  /**
   * The patient and visit block over the results. Every line is a label and a
   * value, sized and weighted apart: a lab that wants the patient name to carry
   * prints its values bold over quieter labels. Px; 0 prints at the results'
   * own `fontSize`.
   */
  patientLabelFontSize: number;
  patientLabelBold: boolean;
  patientValueFontSize: number;
  patientValueBold: boolean;
  /** A line under every line of that block, as the value rows have. */
  patientRowBorder: boolean;
  patientRowBorderStyle: ReportBorderStyle;
  patientRowBorderColor: string;
  /**
   * The visit number as a Code 128 barcode at the end of the block — the same
   * symbology the tube labels print, so one scanner reads both.
   */
  patientBarcode: boolean;
  /**
   * Where that barcode prints: `side`, a column of its own beside the block
   * with the number under it; or `value`, in the visit number's own line, as
   * tall as that line's text — so the block keeps its height.
   */
  patientBarcodePlacement: ReportBarcodePlacement;
  /**
   * The language the block's labels print in. `report` follows the report's
   * own; `ar` / `en` fix it (the block then reads in that language's
   * direction); `both` prints every label in the two languages, the report's
   * first. Values — sex, age, the date — follow the block's language, and the
   * report's under `both`.
   */
  patientLanguage: ReportPatientLanguage;
  /** How the block's labels and values align: `start` (as it always printed), `center` or `end`. */
  patientAlign: ReportAlign;
  /**
   * A border round every label and every value: the block prints as a table
   * of label–value cells, in place of the grid and the line under it. The
   * per-row line (`patientRowBorder`) does not apply inside it.
   */
  patientBorder: boolean;
  patientBorderStyle: ReportBorderStyle;
  patientBorderColor: string;
  /**
   * The heading a CATEGORY's table carries for each sub-category inside it —
   * "Liver function" under Chemistry. Px; 0 prints it at the results' own
   * `fontSize`.
   */
  subCategoryFontSize: number;
  subCategoryColor: string;
  /** The line under a sub-category heading, in px; 0 draws none. */
  subCategoryBorderWidth: number;
  subCategoryBorderStyle: ReportBorderStyle;
  subCategoryBorderColor: string;
  /**
   * The headings inside a test's results — "Microscopic examination". Px;
   * 0 prints them at the results' own `fontSize`.
   */
  sectionFontSize: number;
  sectionColor: string;
  sectionItalic: boolean;
  sectionUnderline: boolean;
  /** The line under a section heading, in px; 0 draws none. */
  sectionBorderWidth: number;
  sectionBorderStyle: ReportBorderStyle;
  sectionBorderColor: string;
  /**
   * The tallest a picture attached to a result prints, in MILLIMETRES — the
   * page is measured in them, and a photograph is sized against the paper
   * rather than against the text. It keeps its aspect ratio and never exceeds
   * the column width.
   */
  imageMaxHeight: number;
  /**
   * The reference column, in px — and the interval printed in brackets when
   * the readings are sentences. Smaller than the results by default: a banded
   * interval runs to three or four lines ("Normal 70 – 109", "Prediabetic
   * 110 – 126", …) and at the results' size it makes every row that tall. 0
   * prints it at the results' own `fontSize`.
   */
  referenceFontSize: number;
  fontSize: number;
  headerBgColor: string;
  headerTextColor: string;
  /** The category name printed over its results table, and its underline. */
  categoryNameColor: string;
  categoryNameItalic: boolean;
  categoryNameUnderline: boolean;
  /** Px; 0 prints the heading at the table's own size, as it always did. */
  categoryNameFontSize: number;
  /** Bold by default — how the heading always printed. */
  categoryNameBold: boolean;
  altRowColor: string;
  criticalColor: string;
  parameterOrder: string[];
}

export type ReportPaperSize = 'A4' | 'A5' | 'Letter';
export type ReportBorderStyle = 'solid' | 'dashed' | 'dotted';
export const REPORT_BORDER_STYLES: readonly ReportBorderStyle[] = ['solid', 'dashed', 'dotted'];
/** The patient block's language: the report's own, one of the two, or both. */
export type ReportPatientLanguage = 'report' | 'ar' | 'en' | 'both';
export const REPORT_PATIENT_LANGUAGES: readonly ReportPatientLanguage[] = ['report', 'ar', 'en', 'both'];
/** Where the visit barcode prints: beside the block, or in the visit number's line. */
export type ReportBarcodePlacement = 'side' | 'value';
export const REPORT_BARCODE_PLACEMENTS: readonly ReportBarcodePlacement[] = ['side', 'value'];
export type ReportOrientation = 'portrait' | 'landscape';

export const REPORT_PAPER_SIZES: readonly ReportPaperSize[] = ['A4', 'A5', 'Letter'];
export const REPORT_ORIENTATIONS: readonly ReportOrientation[] = ['portrait', 'landscape'];

export interface ReportPageConfig {
  size: ReportPaperSize;
  orientation: ReportOrientation;
  /** Millimetres, 0–40. */
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
}

/**
 * How a report prints. `hide*` and `reserve*` are for printing on the lab's
 * own paper and never touch a PDF, which always keeps its header and footer.
 * `repeatHeader` and `showPageNumbers` apply to both.
 */
export interface ReportPrintConfig {
  hideHeader: boolean;
  hideFooter: boolean;
  /** Keep a hidden block's height blank, so results clear what is printed on the paper. */
  reserveHeaderSpace: boolean;
  reserveFooterSpace: boolean;
  /** Header and footer on every page, rather than the header once at the top and the footer once at the end. */
  repeatHeader: boolean;
  showPageNumbers: boolean;
}

/** The look a template decides, without the record around it. */
export interface ReportTemplateConfig {
  header: ReportHeaderConfig;
  footer: ReportFooterConfig;
  body: ReportBodyConfig;
  page: ReportPageConfig;
  print: ReportPrintConfig;
}

/** Any template-shaped value: a record, a platform design, a form value, or nothing. */
export interface PartialTemplate {
  header?: Partial<ReportHeaderConfig> | null;
  footer?: Partial<ReportFooterConfig> | null;
  body?: Partial<ReportBodyConfig> | null;
  page?: Partial<ReportPageConfig> | null;
  print?: Partial<ReportPrintConfig> | null;
}

/** Design-system defaults for a new template, matching the server's. */
export function defaultTemplateConfig(): ReportTemplateConfig {
  return {
    header: { show: true },
    footer: { show: true },
    body: {
      showUnit: true,
      showReferenceRange: true,
      showFlag: true,
      showMethod: false,
      showSampleType: false,
      showPerformedBy: true,
      showVerifiedBy: true,
      showComment: true,
      showSignatures: true,
      showStamp: false,
      singleValueOneRow: true,
      // What the doctor reads a culture for: the drugs that work, in a column of their own.
      cultureLayout: 'panels',
      cultureMic: true,
      // The name as it printed before it was configurable: the results' own
      // size, at the start of the line.
      testNameFontSize: 0,
      testNameAlign: 'start',
      testNameItalic: false,
      testNameUnderline: false,
      // The category, which is what every report has always been headed with.
      tableHeading: 'category',
      layout: 'table',
      showColumnHeader: true,
      customContent: '',
      headerGap: 8,
      rowBorder: false,
      rowBorderStyle: 'solid',
      rowBorderColor: '#d1d5db',
      // No frame: how every value printed before it was offered.
      valueBorder: false,
      valueBorderStyle: 'solid',
      valueBorderColor: '#9ca3af',
      // The patient block a new design starts from: 12px, the values bold over
      // plain labels, framed as a table, the barcode in the visit number's line
      // — the look the platform's own designs use. No line between its lines:
      // the frame already draws one.
      patientLabelFontSize: 12,
      patientLabelBold: false,
      patientValueFontSize: 12,
      patientValueBold: true,
      patientRowBorder: false,
      patientRowBorderStyle: 'solid',
      patientRowBorderColor: '#d1d5db',
      patientBarcode: true,
      patientBarcodePlacement: 'value',
      patientLanguage: 'report',
      patientAlign: 'start',
      patientBorder: true,
      patientBorderStyle: 'solid',
      patientBorderColor: '#d1d5db',
      // A sub-category heading is new, so nothing it defaults to can change a
      // report printed before it existed: no report has one yet. No line by
      // default — the category's own heading already draws one just above it.
      subCategoryFontSize: 0,
      subCategoryColor: '#000000',
      subCategoryBorderWidth: 0,
      subCategoryBorderStyle: 'solid',
      subCategoryBorderColor: '#cccccc',
      // The look section headings had before they were configurable: the results'
      // size, black, over a 1px line of black at 20% — #cccccc on white paper.
      sectionFontSize: 0,
      sectionColor: '#000000',
      sectionItalic: false,
      sectionUnderline: false,
      sectionBorderWidth: 1,
      sectionBorderStyle: 'solid',
      sectionBorderColor: '#cccccc',
      // About a third of an A4 page: big enough to read a sediment field,
      // small enough that a photograph does not push the signatures off.
      imageMaxHeight: 90,
      referenceFontSize: 10,
      fontSize: 12,
      headerBgColor: '#1e3a5f',
      headerTextColor: '#ffffff',
      // The header colour, which the category name printed in before it had its own.
      categoryNameColor: '#1e3a5f',
      categoryNameItalic: false,
      categoryNameUnderline: false,
      categoryNameFontSize: 0,
      categoryNameBold: true,
      altRowColor: '#f0f4fa',
      criticalColor: '#fff5f5',
      parameterOrder: [],
    },
    page: {
      size: 'A4',
      orientation: 'portrait',
      marginTop: 10,
      marginRight: 10,
      marginBottom: 10,
      marginLeft: 10,
    },
    print: {
      hideHeader: false,
      hideFooter: false,
      reserveHeaderSpace: true,
      reserveFooterSpace: true,
      repeatHeader: true,
      showPageNumbers: true,
    },
  };
}

/**
 * A template filled out with the defaults. The report carries `template: null`
 * for a test with no binding in a lab with no default, a template saved before
 * a block existed has none of it, and a designer's form is only ever partly
 * typed — all three render through this, never around it.
 */
export function completeTemplate(template: PartialTemplate | null | undefined): ReportTemplateConfig {
  const defaults = defaultTemplateConfig();
  return {
    header: { ...defaults.header, ...template?.header },
    footer: { ...defaults.footer, ...template?.footer },
    body: { ...defaults.body, ...template?.body },
    page: { ...defaults.page, ...template?.page },
    print: { ...defaults.print, ...template?.print },
  };
}

const PAPER_MM: Record<ReportPaperSize, [number, number]> = {
  A4: [210, 297],
  A5: [148, 210],
  Letter: [215.9, 279.4],
};

/** Paper dimensions in millimetres, with the orientation applied. */
export function paperSizeMm(page: ReportPageConfig): { width: number; height: number } {
  const [width, height] = PAPER_MM[page.size] ?? PAPER_MM.A4;
  return page.orientation === 'landscape' ? { width: height, height: width } : { width, height };
}

/** The CSS margin shorthand for a page: top right bottom left. */
export function pageMarginCss(page: ReportPageConfig): string {
  return `${page.marginTop}mm ${page.marginRight}mm ${page.marginBottom}mm ${page.marginLeft}mm`;
}

/** CSS pixels per millimetre at the web's 96 dpi. */
export const PX_PER_MM = 96 / 25.4;

/**
 * The page-number line, per report language. The Arabic one is figures only:
 * the PDF export draws this line with a font that has no Arabic letters.
 */
export const PAGE_NUMBER_LABELS: Record<ReportLanguage, string> = {
  en: 'Page {page} of {pages}',
  ar: '{page} / {pages}',
};

/** @deprecated The English line — use `PAGE_NUMBER_LABELS[language]`. */
export const PAGE_NUMBER_LABEL = PAGE_NUMBER_LABELS.en;

// ----- the letterhead -----------------------------------------------------------

export type LetterheadElementType =
  | 'logo'
  | 'image'
  | 'labField'
  | 'customField'
  | 'text'
  | 'divider'
  | 'spacer'
  | 'signatures'
  | 'stamp';

export const LETTERHEAD_ELEMENT_TYPES: readonly LetterheadElementType[] = [
  'logo',
  'labField',
  'customField',
  'text',
  'image',
  'signatures',
  'stamp',
  'divider',
  'spacer',
];

/**
 * The two elements that print what the report SIGNS with — the lab profile's
 * signatures and its stamp. A letterhead that carries one prints it on every
 * page (in the footer, the usual place), so the sheet does not print it again
 * after the last analysis.
 */
export const SIGNING_ELEMENT_TYPES = ['signatures', 'stamp'] as const;
export type SigningElementType = (typeof SIGNING_ELEMENT_TYPES)[number];

/** Which of the signing elements a block places anywhere in its rows. */
export function signingElementsOf(block: LetterheadBlock): Set<SigningElementType> {
  const found = new Set<SigningElementType>();
  // A ready picture stands in for the rows, and whatever they place does not print.
  if (block.image) return found;
  for (const row of block.rows) {
    for (const element of [...row.start, ...row.center, ...row.end]) {
      if ((SIGNING_ELEMENT_TYPES as readonly string[]).includes(element.type)) {
        found.add(element.type as SigningElementType);
      }
    }
  }
  return found;
}

/** What a `labField` element prints from the lab profile. */
export type LetterheadLabField =
  | 'name'
  | 'nameAr'
  | 'phone'
  | 'whatsapp'
  | 'email'
  | 'website'
  | 'address'
  | 'licenseNumber'
  | 'taxNumber'
  | 'accreditation'
  | 'contactLine'
  | 'registrationLine'
  | 'footerNote';

export const LETTERHEAD_LAB_FIELDS: readonly LetterheadLabField[] = [
  'name',
  'nameAr',
  'contactLine',
  'phone',
  'whatsapp',
  'email',
  'website',
  'address',
  'registrationLine',
  'licenseNumber',
  'taxNumber',
  'accreditation',
  'footerNote',
];

export type LetterheadAlign = 'start' | 'center' | 'end';
export const LETTERHEAD_ALIGNS: readonly LetterheadAlign[] = ['start', 'center', 'end'];

/** Which side of its text a contact icon sits on. */
export const LETTERHEAD_ICON_PLACEMENTS = ['before', 'after'] as const;
export type LetterheadIconPlacement = (typeof LETTERHEAD_ICON_PLACEMENTS)[number];

/**
 * Where a line of the report sits across its width — the same three a
 * letterhead column takes, named for the report so a body setting does not read
 * as though it belonged to the letterhead.
 */
export type ReportAlign = LetterheadAlign;
export const REPORT_ALIGNS = LETTERHEAD_ALIGNS;

/** What the heading over a results table names. */
export const REPORT_BODY_LAYOUTS = ['table', 'twoColumns', 'prose', 'custom'] as const;
export type ReportBodyLayout = (typeof REPORT_BODY_LAYOUTS)[number];

export const REPORT_TABLE_HEADINGS = ['category', 'test'] as const;
export type ReportTableHeading = (typeof REPORT_TABLE_HEADINGS)[number];

/** The three columns of a letterhead row. */
export type LetterheadColumn = 'start' | 'center' | 'end';
export const LETTERHEAD_COLUMNS: readonly LetterheadColumn[] = ['start', 'center', 'end'];

export interface LetterheadElement {
  type: LetterheadElementType;
  /** `labField`: which profile field. */
  field?: LetterheadLabField;
  /** `customField`: the `key` of one of the fields the lab added to its profile. */
  key?: string;
  /** `labField`, `customField`: printed before a text value, such as "Tel". */
  label?: string;
  /** `text`: rich HTML — rendered through the sanitizer only. */
  html?: string;
  /** `image`: an https or data:image URL. */
  image?: string;
  /**
   * `logo`, `image`, `spacer`: height in px; `divider`: thickness;
   * `signatures`: each signature's picture; `stamp`: the stamp.
   */
  height?: number;
  /** `text`, `labField`, `signatures` (the signer's name and title): px; unset inherits the block's size. */
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  /** #RRGGBB; unset inherits. */
  color?: string;
  /**
   * A `labField` whose field is a means of CONTACT — a phone, a WhatsApp
   * number, an email address, a postal address — prints a small icon before
   * it, so a letterhead reads as contact details rather than as four unlabelled
   * lines. Off unless asked for; the icon each field takes is fixed (see
   * `CONTACT_ICONS`), and only its size and colour are the laboratory's.
   */
  icon?: boolean;
  /** Px; unset takes the line's own font size. */
  iconSize?: number;
  /** #RRGGBB; unset takes the line's own colour. */
  iconColor?: string;
  /** Which side of the text it sits on. Before it unless asked otherwise. */
  iconPlacement?: LetterheadIconPlacement;
  /**
   * A disc behind the icon. Set, the icon becomes a round chip — the icon
   * centred in a circle of this colour — which is how a letterhead marks its
   * contact details off from its name. Unset, the icon prints on its own.
   */
  iconBgColor?: string;
}

/**
 * The icon each contact field prints, from the shared sprite. Fixed rather
 * than chosen: a letterhead where one laboratory put a padlock beside its
 * telephone number is not a letterhead anybody wants to receive.
 */
export const CONTACT_ICONS: Partial<Record<LetterheadLabField, string>> = {
  phone: 'call',
  whatsapp: 'whatsapp',
  email: 'mail',
  address: 'location',
  website: 'global',
};

export interface LetterheadRow {
  start: LetterheadElement[];
  center: LetterheadElement[];
  end: LetterheadElement[];
  /**
   * How each column aligns what it holds. The centre one has always been
   * settable; the outer two used to be fixed to the edges they sit on, which
   * is what they still default to — a start column that centres its lines is a
   * layout, not a mistake, and there was no way to ask for it.
   */
  startAlign: LetterheadAlign;
  centerAlign: LetterheadAlign;
  endAlign: LetterheadAlign;
  /** A band behind this row; unset shows the block's. */
  bgColor?: string;
  textColor?: string;
  /** A line under the row. */
  divider: boolean;
}

export interface LetterheadBlock {
  rows: LetterheadRow[];
  /**
   * A READY header or footer as one picture (the owner, 2026-12-12) — the
   * lab's printed letterhead, scanned or exported by its designer. Set, the
   * block draws this picture across the page's width at its own proportions
   * and nothing else: not its rows, background, padding, height or line. The
   * rows stay in the form and the record, and draw again once it is removed.
   */
  image?: string;
  bgColor: string;
  textColor: string;
  /** px — and the blank kept when printing on letterhead paper hides the block. */
  minHeight: number;
  paddingX: number;
  paddingY: number;
  fontSize: number;
  /** The line between the block and the results; 0 draws none. */
  borderWidth: number;
  borderColor: string;
}

export interface Letterhead {
  header: LetterheadBlock;
  footer: LetterheadBlock;
}

export type LetterheadPart = 'header' | 'footer';

/** An empty block with the server's defaults. */
export function defaultLetterheadBlock(part: LetterheadPart): LetterheadBlock {
  return part === 'header'
    ? {
        rows: [],
        bgColor: '#ffffff',
        textColor: '#1f2937',
        minHeight: 110,
        paddingX: 24,
        paddingY: 12,
        fontSize: 12,
        borderWidth: 2,
        borderColor: '#1e3a5f',
      }
    : {
        rows: [],
        bgColor: '#ffffff',
        textColor: '#64748b',
        minHeight: 50,
        paddingX: 24,
        paddingY: 8,
        fontSize: 10,
        borderWidth: 1,
        borderColor: '#cbd5e1',
      };
}

export function emptyLetterheadRow(): LetterheadRow {
  return {
    start: [],
    center: [],
    end: [],
    startAlign: 'start',
    centerAlign: 'center',
    endAlign: 'end',
    divider: false,
  };
}

/**
 * The letterhead a lab prints before it designs one — the look templates had
 * on their own: the logo beside the lab's details on a navy band, and the lab's
 * note in the footer. The server derives the same one (`letterheadFromTemplate`).
 */
export function defaultLetterhead(): Letterhead {
  return {
    header: {
      rows: [
        {
          start: [{ type: 'logo', height: 80 }],
          center: [
            { type: 'labField', field: 'name', fontSize: 18, bold: true },
            { type: 'labField', field: 'contactLine', fontSize: 11 },
            { type: 'labField', field: 'address', fontSize: 11 },
            { type: 'labField', field: 'registrationLine', fontSize: 11 },
          ],
          end: [],
          startAlign: 'start',
          centerAlign: 'start',
          endAlign: 'end',
          divider: false,
        },
      ],
      bgColor: '#1e3a5f',
      textColor: '#ffffff',
      minHeight: 120,
      paddingX: 24,
      paddingY: 12,
      fontSize: 12,
      borderWidth: 0,
      borderColor: '#1e3a5f',
    },
    footer: {
      rows: [
        {
          start: [],
          center: [{ type: 'labField', field: 'footerNote', fontSize: 11 }],
          end: [],
          startAlign: 'start',
          centerAlign: 'start',
          endAlign: 'end',
          divider: false,
        },
      ],
      bgColor: '#f8fafc',
      textColor: '#64748b',
      minHeight: 60,
      paddingX: 24,
      paddingY: 12,
      fontSize: 12,
      borderWidth: 0,
      borderColor: '#cbd5e1',
    },
  };
}

type PartialLetterhead = {
  header?: Partial<LetterheadBlock> | null;
  footer?: Partial<LetterheadBlock> | null;
} | null | undefined;

/** A letterhead with every missing field defaulted; none at all is `defaultLetterhead()`. */
export function completeLetterhead(value: PartialLetterhead): Letterhead {
  if (!value) return defaultLetterhead();
  return {
    header: completeBlock('header', value.header),
    footer: completeBlock('footer', value.footer),
  };
}

function completeBlock(part: LetterheadPart, block: Partial<LetterheadBlock> | null | undefined): LetterheadBlock {
  const defaults = defaultLetterheadBlock(part);
  const merged = { ...defaults };
  for (const [key, value] of Object.entries(block ?? {})) {
    if (value !== undefined && value !== null) (merged as Record<string, unknown>)[key] = value;
  }
  return { ...merged, rows: (block?.rows ?? []).map(completeRow) };
}

function completeRow(row: Partial<LetterheadRow>): LetterheadRow {
  return {
    start: row.start ?? [],
    center: row.center ?? [],
    end: row.end ?? [],
    // A letterhead saved before the outer two were settable reads as the edges
    // it was drawn at, so nothing it prints changes.
    startAlign: row.startAlign ?? 'start',
    centerAlign: row.centerAlign ?? 'center',
    endAlign: row.endAlign ?? 'end',
    divider: row.divider ?? false,
    ...(row.bgColor ? { bgColor: row.bgColor } : {}),
    ...(row.textColor ? { textColor: row.textColor } : {}),
  };
}

// ----- the assembled report -----------------------------------------------------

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
  /**
   * The reading's CODE — `MCV`. What a WRITTEN report names it by, and the
   * only stable key it has: a name is bilingual and gets renamed.
   */
  code?: string | null;
  /** Printed instead of `name` when set — the parameter's `WBCs`. */
  reportKey?: string | null;
  value: string;
  unit?: string | null;
  flag: string;
  /**
   * From the result's reference SNAPSHOT — the interval actually applied when
   * the value was flagged, not the parameter's configuration today.
   */
  normalFrom?: number | null;
  normalTo?: number | null;
  /** For text parameters: the values that counted as normal. */
  textOptions?: string[];
  /** Printed instead of a numeric band when the lab configured prose (`< 15`). */
  displayText?: string | null;
  /** The laboratory's own line for this answer, stored with the result. */
  comment?: string | null;
  /**
   * The heading of the test it prints under — "Microscopic examination" — or
   * none. The API sends a section's rows together, so a heading goes wherever
   * this changes.
   */
  section?: string | null;
  /**
   * The ABSOLUTE count paired with this reading — the neutrophil count under
   * the neutrophil percentage. The API folds it into this row rather than
   * sending it as a row of its own, and the sheet prints it on a second line in
   * the SAME columns, so the pair is read across instead of hunted for in two
   * places. Absent wherever the analysis pairs nothing.
   */
  absolute?: ReportPairedValue | null;
  /** The analysis charts this reading's earlier values beside it. */
  showTrend?: boolean;
}

/** The second reading printed under a row — see `ReportParameter.absolute`. */
export interface ReportPairedValue {
  name: string;
  /** Its own code — the absolute half of a pair is a reading a template can name. */
  code?: string | null;
  /** The analysis charts this half's earlier values too. */
  showTrend?: boolean;
  value: string;
  unit?: string | null;
  flag: string;
  normalFrom?: number | null;
  normalTo?: number | null;
  textOptions?: string[];
  displayText?: string | null;
  comment?: string | null;
}

/** One earlier result of an analysis — see `ReportTest.previous`. */
export interface ReportPreviousResult {
  /** The earlier visit's date. */
  date: string | Date;
  visitCode?: string | null;
  readings: {
    /** Short: the report key, else the code, else the name. */
    label: string;
    /** The parameter's code — what matches it to today's row for a trend chart. */
    code?: string | null;
    /** `false`: sent for the trend chart only, not printed in the "previous" line. */
    print?: boolean;
    value: string;
    unit?: string | null;
    flag: string;
  }[];
}

/** A picture printed under an analysis. */
export interface ReportImage {
  src: string;
  caption?: string | null;
}

/**
 * A histogram from a cell counter, as the API sends it: the curve's heights
 * to draw (`points`, one per channel), or the analyser's own picture (`src`,
 * embedded) when it sent no numbers — with the dividing lines it drew, in the
 * curve's channels. One of the two is there.
 */
export interface ReportHistogram {
  kind: 'wbc' | 'rbc' | 'plt' | 'other';
  /** The analyser's own name for it: what one of kind `other` is titled. */
  name?: string | null;
  points?: number[] | null;
  src?: string | null;
  lines?: number[] | null;
}

export interface ReportTest {
  name: string;
  /**
   * The analysis's CODE, when the API sent one — its stable identity, and what
   * a bespoke renderer is registered against. A name is bilingual and gets
   * renamed; a code is what a formula names and a price list points at.
   */
  code?: string | null;
  /**
   * The category it prints under — "Virology" — or none when the API could not
   * read it. The API sends a category's tests together, so a heading goes
   * wherever this changes.
   */
  category?: string | null;
  /**
   * The heading INSIDE that category's table — "Liver function" under
   * Chemistry — when the test's category sits under another. None for a test
   * whose category is top-level, and those print before any heading. The API
   * sends a sub-category's tests together, so a heading goes wherever this
   * changes.
   */
  subCategory?: string | null;
  method?: string | null;
  sampleType?: string | null;
  verifiedAt?: string | null;
  verifiedBy?: string | null;
  performedBy?: string | null;
  isAmended: boolean;
  /**
   * The histograms the analyser sent with these values — a blood count's WBC,
   * RBC and PLT, in that order — printed at the top of the column beside the
   * analysis, each in the same frame whatever the analyser.
   */
  histograms?: ReportHistogram[] | null;
  /**
   * The ANALYSIS prints on a page of its own — a blood count, a urine or stool
   * examination, a lipid profile. The analysis alone decides: since 2026-12-02 a
   * report design has no such switch (the owner: not the design page's job).
   * Sent only when true.
   */
  fullPage?: boolean;
  /**
   * The note saved with the result — it belongs to no column, so it prints
   * under the analysis across the full width. It starts from the analysis's own
   * `reportComment` at entry; what was saved is what prints.
   */
  comment?: string | null;
  /**
   * What the ANALYSIS says of its own numbers — "Microcytic hypochromic
   * pattern" over a blood count. The API works these out from the test's rules
   * when the result is verified and stores them with it, so a reprint says what
   * it said on the day. Absent where the lab configured no rules.
   */
  interpretations?: { title: string; text: string }[];
  /**
   * The patient's earlier results for this analysis, newest first — present
   * only when the report was asked for them (`?previous=N`). Printed straight
   * under the analysis's own rows, one line per earlier visit.
   */
  previous?: ReportPreviousResult[];
  /**
   * Pictures attached to the result — a urine sediment photograph, an
   * analyser histogram — printed under the analysis across the full width.
   * Each `src` is a `data:` URL the API embedded: a printed page carries no
   * Authorization header, so the report brings the bytes with it.
   */
  images?: ReportImage[];
  /** In the analysis order the lab set — not the stored order. */
  parameters: ReportParameter[];
  /**
   * A culture's result — what grew, and each organism's sensitivities — on an
   * analysis that is a culture; absent on every other. Printed under the
   * analysis as an antibiogram: a row per antibiotic, a column per organism.
   */
  culture?: ReportCulture | null;
  /**
   * A PRELIMINARY report of a culture still on the bench: where it stood at its
   * latest reading, hours after plating. The report words it, in its language,
   * under a "Preliminary report — final report to follow" band.
   */
  preliminary?: ReportPreliminary | null;
  /** The resolved template's look, or null: nothing bound and no default. */
  template: PartialTemplate | null;
}

/**
 * How a culture's sensitivities are laid out on the report:
 *
 *  - `panels` — each organism a panel, its antibiotics in three columns:
 *    Sensitive ✓, Intermediate ~, Resistant ✗. The drugs that work are read
 *    down one column, without matching letters to names across a row.
 *  - `table`  — one row per antibiotic, one column per organism: for comparing
 *    two organisms, drug by drug.
 *  - `lists`  — "Sensitive to: …" / "Resistant to: …", one line each: the
 *    shortest, for a report that must fit a page.
 */
export type ReportCultureLayout = 'panels' | 'table' | 'lists';

/** Where a culture stood on the bench — the stages of its daily readings. */
export type ReportCultureStage = 'plated' | 'no_growth_yet' | 'growth' | 'sensitivity_set' | 'note';

/** A culture's preliminary report, as the API sends it (`?preliminary=`). */
export interface ReportPreliminary {
  stage: ReportCultureStage;
  /** Hours since plating, at the latest reading. */
  hours: number;
  /** The latest colony count noted, if any. */
  count?: string | null;
  at?: string | null;
}

/** What a culture plate showed. Only `growth` names organisms. */
export type ReportCultureGrowth = 'no_growth' | 'growth' | 'normal_flora' | 'contaminated';

/** An organism's response to one antibiotic. */
export type ReportSusceptibility = 'S' | 'I' | 'R';

/** A culture's result, as the API sends it (`Result.culture`). */
export interface ReportCulture {
  growth: ReportCultureGrowth;
  isolates: ReportCultureIsolate[];
}

export interface ReportCultureIsolate {
  organism: { code?: string; name: string };
  /** The colony count as entered — `>100,000 CFU/mL`. */
  count?: string;
  note?: string;
  antibiotics: { code?: string; name: string; result: ReportSusceptibility; mic?: string }[];
}

/** Someone who signs the report, from the lab profile. */
export interface ReportLabSignature {
  name: string;
  title?: string | null;
  mode: 'image' | 'text';
  image?: string | null;
  text?: string | null;
}

/** What the report prints about the laboratory, from its profile. */
export interface ReportLab {
  /** English, falling back to Arabic. */
  name: string;
  nameAr?: string | null;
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
  /** Only the signatures the lab chose to show on reports. */
  signatures: ReportLabSignature[];
  /** The fields the lab added to its profile; absent from an older API. */
  customFields?: ReportLabCustomField[];
}

/**
 * A field the lab added to its profile itself — a commercial register number, a
 * QR code — which a `customField` element prints wherever the letterhead places
 * it. `key` is what the letterhead names it by, so the label can be renamed.
 */
export interface ReportLabCustomField {
  key: string;
  label: string;
  kind: 'text' | 'image';
  text?: string | null;
  image?: string | null;
}

/**
 * What a report prints its own words in — labels, sex, specimen, flag words. The
 * lab's choice, saved with its letterhead; what the lab typed prints as typed.
 */
export const REPORT_LANGUAGES = ['en', 'ar'] as const;
export type ReportLanguage = (typeof REPORT_LANGUAGES)[number];

export interface VisitReport {
  patient: ReportPatient;
  visit: ReportVisit;
  tests: ReportTest[];
  /** The lab profile; null only when the tenant record cannot be read. */
  lab?: ReportLab | null;
  /** The header and footer to draw; absent from an older API, which draws the default. */
  letterhead?: Letterhead | null;
  /** The lab's report language; absent from an older API, which prints English. */
  language?: ReportLanguage | null;
  /** @deprecated Echo of the old query flag. The template's `print` block decides now. */
  printMode?: boolean;
  /**
   * The patient's own way back to these results online: the visit's link, and
   * the QR printed beside the patient block. Null (or absent, from an older
   * API) on a laboratory's own server and where the laboratory switched it off.
   */
  access?: ReportPatientAccess | null;
}

/**
 * A visit's link for its patient, as the lab API sends it with the report.
 * `qr` is ONE SVG path in `viewBox="0 0 size size"`, its quiet zone counted —
 * drawn like the barcode, so it prints sharp on paper and in the PDF.
 */
export interface ReportPatientAccess {
  url: string;
  qr: { size: number; path: string } | null;
}

/** The page-level look of a visit report: the first test's template, as the sheet renders it. */
export function reportLook(report: VisitReport): ReportTemplateConfig {
  return completeTemplate(report.tests[0]?.template);
}

/** `report-V-0001` — the PDF's file name and the print job's title. */
export function reportFileName(report: VisitReport): string {
  return `report-${report.visit.code || 'visit'}`.replace(/[\\/:*?"<>|\s]+/g, '-');
}

/** "Tel … · WhatsApp … · email · website" — the lab's contacts on one line. */
export function contactLine(lab: ReportLab): string {
  return [
    lab.phone ? `Tel ${lab.phone}` : '',
    lab.whatsapp ? `WhatsApp ${lab.whatsapp}` : '',
    lab.email ?? '',
    lab.website ?? '',
  ]
    .filter(Boolean)
    .join('  ·  ');
}

/** "License No. … · Tax No. … · accreditation" — the lab's registrations on one line. */
export function registrationLine(lab: ReportLab): string {
  return [
    lab.licenseNumber ? `License No. ${lab.licenseNumber}` : '',
    lab.taxNumber ? `Tax No. ${lab.taxNumber}` : '',
    lab.accreditation ?? '',
  ]
    .filter(Boolean)
    .join('  ·  ');
}

/** What a `labField` element prints for a lab — '' when the profile has none. */
export function labFieldText(lab: ReportLab | null | undefined, field: LetterheadLabField | '' | null | undefined): string {
  if (!lab || !field) return '';
  switch (field) {
    case 'contactLine':
      return contactLine(lab);
    case 'registrationLine':
      return registrationLine(lab);
    case 'footerNote':
      return lab.reportFooterNote ?? '';
    default:
      return (lab[field] as string | null | undefined) ?? '';
  }
}

/** The lab's own field a `customField` element names — null once the profile no longer has it. */
export function labCustomField(
  lab: ReportLab | null | undefined,
  key: string | null | undefined,
): ReportLabCustomField | null {
  if (!lab || !key) return null;
  return lab.customFields?.find((field) => field.key === key) ?? null;
}

/**
 * A reference interval as the lines it prints on.
 *
 * A lab writes a banded interval as ONE text — "Normal 70 – 109", then
 * "Prediabetic 110 – 126", then "Diabetic > 126" — and types the breaks either
 * as real line breaks or as a literal `\n`, because for a long time the field it
 * typed them into was a single-line input that could not hold a real one. Both
 * are honoured, so an interval saved either way prints the same. Blank lines
 * are dropped: a trailing break is not a line of the interval.
 */
export function referenceLines(text: string | null | undefined): string[] {
  if (!text) return [];
  return text
    .split(/\r?\n|\\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** The same interval on one line, for a place that cannot break it — a sentence, a placeholder. */
export function referenceInline(text: string | null | undefined): string {
  return referenceLines(text).join(' / ');
}
