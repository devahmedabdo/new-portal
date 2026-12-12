import { FormGroup, NonNullableFormBuilder, Validators } from '@angular/forms';

import {
  PartialTemplate,
  ReportBodyConfig,
  ReportBarcodePlacement,
  ReportBodyLayout,
  ReportCultureLayout,
  ReportBorderStyle,
  ReportPatientLanguage,
  ReportOrientation,
  ReportPageConfig,
  ReportPaperSize,
  ReportAlign,
  ReportPrintConfig,
  ReportTableHeading,
  completeTemplate,
  defaultTemplateConfig,
} from '../report-design.models';

const HEX = /^#[0-9a-fA-F]{6}$/;
/** Millimetres, mirroring the API's 0–40. */
const MARGIN = [Validators.required, Validators.min(0), Validators.max(40)];

/**
 * The `body`, `page` and `print` groups of a design form — spread into the
 * page's own group, where `lab-report-settings` finds them.
 *
 * `body.parameterOrder` is deliberately absent: it names one lab's parameters,
 * and a PATCH that leaves it out keeps whatever the template had.
 */
export function reportSettingsControls(fb: NonNullableFormBuilder): {
  body: FormGroup;
  page: FormGroup;
  print: FormGroup;
} {
  const defaults = defaultTemplateConfig();
  return {
    body: fb.group({
      showUnit: fb.control(defaults.body.showUnit),
      showReferenceRange: fb.control(defaults.body.showReferenceRange),
      showFlag: fb.control(defaults.body.showFlag),
      showMethod: fb.control(defaults.body.showMethod),
      showSampleType: fb.control(defaults.body.showSampleType),
      showPerformedBy: fb.control(defaults.body.showPerformedBy),
      showVerifiedBy: fb.control(defaults.body.showVerifiedBy),
      showComment: fb.control(defaults.body.showComment),
      showSignatures: fb.control(defaults.body.showSignatures),
      showStamp: fb.control(defaults.body.showStamp),
      singleValueOneRow: fb.control(defaults.body.singleValueOneRow),
      cultureLayout: fb.control<ReportCultureLayout>(defaults.body.cultureLayout),
      cultureMic: fb.control(defaults.body.cultureMic),
      testNameFontSize: fb.control(defaults.body.testNameFontSize, [Validators.required, Validators.min(0), Validators.max(32)]),
      testNameAlign: fb.control<ReportAlign>(defaults.body.testNameAlign),
      testNameItalic: fb.control(defaults.body.testNameItalic),
      testNameUnderline: fb.control(defaults.body.testNameUnderline),
      layout: fb.control<ReportBodyLayout>(defaults.body.layout),
      showColumnHeader: fb.control(defaults.body.showColumnHeader),
      customContent: fb.control(defaults.body.customContent),
      tableHeading: fb.control<ReportTableHeading>(defaults.body.tableHeading),
      headerGap: fb.control(defaults.body.headerGap, [Validators.required, Validators.min(0), Validators.max(40)]),
      rowBorder: fb.control(defaults.body.rowBorder),
      rowBorderStyle: fb.control<ReportBorderStyle>(defaults.body.rowBorderStyle),
      rowBorderColor: fb.control(defaults.body.rowBorderColor, Validators.pattern(HEX)),
      valueBorder: fb.control(defaults.body.valueBorder),
      valueBorderStyle: fb.control<ReportBorderStyle>(defaults.body.valueBorderStyle),
      valueBorderColor: fb.control(defaults.body.valueBorderColor, Validators.pattern(HEX)),
      patientLabelFontSize: fb.control(defaults.body.patientLabelFontSize, [Validators.required, Validators.min(0), Validators.max(24)]),
      patientLabelBold: fb.control(defaults.body.patientLabelBold),
      patientValueFontSize: fb.control(defaults.body.patientValueFontSize, [Validators.required, Validators.min(0), Validators.max(24)]),
      patientValueBold: fb.control(defaults.body.patientValueBold),
      patientRowBorder: fb.control(defaults.body.patientRowBorder),
      patientRowBorderStyle: fb.control<ReportBorderStyle>(defaults.body.patientRowBorderStyle),
      patientRowBorderColor: fb.control(defaults.body.patientRowBorderColor, Validators.pattern(HEX)),
      patientBarcode: fb.control(defaults.body.patientBarcode),
      patientBarcodePlacement: fb.control<ReportBarcodePlacement>(defaults.body.patientBarcodePlacement),
      patientLanguage: fb.control<ReportPatientLanguage>(defaults.body.patientLanguage),
      patientAlign: fb.control<ReportAlign>(defaults.body.patientAlign),
      patientBorder: fb.control(defaults.body.patientBorder),
      patientBorderStyle: fb.control<ReportBorderStyle>(defaults.body.patientBorderStyle),
      patientBorderColor: fb.control(defaults.body.patientBorderColor, Validators.pattern(HEX)),
      subCategoryFontSize: fb.control(defaults.body.subCategoryFontSize, [Validators.required, Validators.min(0), Validators.max(24)]),
      subCategoryColor: fb.control(defaults.body.subCategoryColor, Validators.pattern(HEX)),
      subCategoryBorderWidth: fb.control(defaults.body.subCategoryBorderWidth, [Validators.required, Validators.min(0), Validators.max(6)]),
      subCategoryBorderStyle: fb.control<ReportBorderStyle>(defaults.body.subCategoryBorderStyle),
      subCategoryBorderColor: fb.control(defaults.body.subCategoryBorderColor, Validators.pattern(HEX)),
      sectionFontSize: fb.control(defaults.body.sectionFontSize, [Validators.required, Validators.min(0), Validators.max(24)]),
      sectionColor: fb.control(defaults.body.sectionColor, Validators.pattern(HEX)),
      sectionItalic: fb.control(defaults.body.sectionItalic),
      sectionUnderline: fb.control(defaults.body.sectionUnderline),
      sectionBorderWidth: fb.control(defaults.body.sectionBorderWidth, [Validators.required, Validators.min(0), Validators.max(6)]),
      sectionBorderStyle: fb.control<ReportBorderStyle>(defaults.body.sectionBorderStyle),
      sectionBorderColor: fb.control(defaults.body.sectionBorderColor, Validators.pattern(HEX)),
      imageMaxHeight: fb.control(defaults.body.imageMaxHeight, [Validators.required, Validators.min(20), Validators.max(250)]),
      referenceFontSize: fb.control(defaults.body.referenceFontSize, [Validators.required, Validators.min(0), Validators.max(20)]),
      fontSize: fb.control(defaults.body.fontSize, [Validators.required, Validators.min(8), Validators.max(20)]),
      headerBgColor: fb.control(defaults.body.headerBgColor, Validators.pattern(HEX)),
      headerTextColor: fb.control(defaults.body.headerTextColor, Validators.pattern(HEX)),
      categoryNameColor: fb.control(defaults.body.categoryNameColor, Validators.pattern(HEX)),
      categoryNameItalic: fb.control(defaults.body.categoryNameItalic),
      categoryNameUnderline: fb.control(defaults.body.categoryNameUnderline),
      categoryNameFontSize: fb.control(defaults.body.categoryNameFontSize, [Validators.required, Validators.min(0), Validators.max(32)]),
      categoryNameBold: fb.control(defaults.body.categoryNameBold),
      altRowColor: fb.control(defaults.body.altRowColor, Validators.pattern(HEX)),
      criticalColor: fb.control(defaults.body.criticalColor, Validators.pattern(HEX)),
    }),
    page: fb.group({
      size: fb.control<ReportPaperSize>(defaults.page.size),
      orientation: fb.control<ReportOrientation>(defaults.page.orientation),
      marginTop: fb.control(defaults.page.marginTop, MARGIN),
      marginRight: fb.control(defaults.page.marginRight, MARGIN),
      marginBottom: fb.control(defaults.page.marginBottom, MARGIN),
      marginLeft: fb.control(defaults.page.marginLeft, MARGIN),
    }),
    print: fb.group({
      hideHeader: fb.control(defaults.print.hideHeader),
      hideFooter: fb.control(defaults.print.hideFooter),
      reserveHeaderSpace: fb.control(defaults.print.reserveHeaderSpace),
      reserveFooterSpace: fb.control(defaults.print.reserveFooterSpace),
      repeatHeader: fb.control(defaults.print.repeatHeader),
      showPageNumbers: fb.control(defaults.print.showPageNumbers),
    }),
  };
}

/** What a loaded template (or design) puts into those groups. */
export function reportSettingsValue(template: PartialTemplate | null | undefined): {
  body: Omit<ReportBodyConfig, 'parameterOrder'>;
  page: ReportPageConfig;
  print: ReportPrintConfig;
} {
  const look = completeTemplate(template);
  const { parameterOrder: _order, ...body } = look.body;
  return { body, page: { ...look.page }, print: { ...look.print } };
}

/** The numbers a form holds, back as numbers — a cleared number input is '' until then. */
export function reportSettingsPayload(value: {
  body?: Partial<ReportBodyConfig>;
  page?: Partial<ReportPageConfig>;
  print?: Partial<ReportPrintConfig>;
}): { body: Partial<ReportBodyConfig>; page: Partial<ReportPageConfig>; print: Partial<ReportPrintConfig> } {
  const page = { ...value.page };
  for (const key of ['marginTop', 'marginRight', 'marginBottom', 'marginLeft'] as const) {
    if (page[key] !== undefined) page[key] = Number(page[key]);
  }
  const body = { ...value.body };
  // Every number the form can hold. A missing one here reaches the API as the
  // STRING the input produced, and Zod refuses the whole save with nothing on
  // screen pointing at the field that did it.
  for (const key of [
    'fontSize',
    'headerGap',
    'patientLabelFontSize',
    'patientValueFontSize',
    'subCategoryFontSize',
    'subCategoryBorderWidth',
    'sectionFontSize',
    'sectionBorderWidth',
    'imageMaxHeight',
    'referenceFontSize',
    'testNameFontSize',
  ] as const) {
    if (body[key] !== undefined) body[key] = Number(body[key]);
  }
  return { body, page, print: { ...value.print } };
}
