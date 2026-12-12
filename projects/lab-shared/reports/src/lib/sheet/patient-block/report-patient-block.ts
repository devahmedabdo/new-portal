import { DatePipe, NgTemplateOutlet, formatDate } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { doctorTitle } from '@lab-shared/models';
import { code128Bars } from '@space/core-print';

import { ReportBodyConfig, ReportLanguage, VisitReport } from '../../report-design.models';
import { ageOnVisit } from '../patient-age';
import { DATE_FORMATS, LABELS, sexWord, textStyle } from '../report-dictionary';

/** The block as it always printed: a line under it, the page's own padding. */
const PLAIN = 'border-b border-black/20 px-6 py-4';
/** Bordered: the table draws its own lines, so the one under the block goes. */
const BORDERED = 'px-6 py-4';

/** One label and its value, as the bordered table prints them. */
export interface PatientEntry {
  key: 'patient' | 'visitCode' | 'patientCode' | 'date' | 'sexAge' | 'referringDoctor' | 'insuranceCard';
  label: string;
  /** Under `both`, the label again in the other language. */
  second: string | null;
  value: string;
}

/**
 * Width of one bar module of the in-line barcode. 0.3 mm is inside Code 128's
 * printable range for a desk scanner and keeps a visit number of seven
 * characters near 34 mm — beside the number, in half the block's width.
 */
const INLINE_MODULE_MM = 0.3;

/**
 * Who the report is about: the patient and the visit, above the results, in a
 * grid of label and value columns — with the visit number as a barcode, beside
 * the block or in the visit number's own line, when the template prints it.
 *
 * Styled by the report's LOOK (`body`) rather than any one test's template: it
 * prints once, at the top of every sheet, over tables that may each have their
 * own. A size left at 0 is not written at all, and nothing is written for a
 * setting left at its default — so an untouched template prints the block
 * exactly as it did before any of this was configurable.
 */
@Component({
  selector: 'lab-report-patient-block',
  templateUrl: './report-patient-block.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, NgTemplateOutlet],
  host: { class: 'block' },
})
export class ReportPatientBlock {
  readonly report = input.required<VisitReport>();
  readonly body = input.required<ReportBodyConfig>();
  readonly lang = input.required<ReportLanguage>();

  /**
   * The language the block reads in: one the template fixes, else the report's
   * own — which is also what `both` prints first, and its values in.
   */
  protected readonly blockLang = computed<ReportLanguage>(() => {
    const chosen = this.body().patientLanguage;
    return chosen === 'ar' || chosen === 'en' ? chosen : this.lang();
  });

  /**
   * The block's direction, written only when it reads in a language other than
   * the page's: an Arabic block on an English report runs right to left, and an
   * untouched block carries no attribute at all.
   */
  protected readonly dir = computed(() => {
    const block = this.blockLang();
    return block === this.lang() ? null : block === 'ar' ? 'rtl' : 'ltr';
  });

  protected readonly labels = computed(() => LABELS[this.blockLang()]);
  /** Under `both`, each label again in the other language, printed beneath it. */
  protected readonly secondLabels = computed(() =>
    this.body().patientLanguage === 'both' ? LABELS[this.lang() === 'ar' ? 'en' : 'ar'] : null,
  );
  protected readonly dates = computed(() => DATE_FORMATS[this.blockLang()]);

  /**
   * The patient's age ON THE VISIT, in place of the date of birth: a report
   * reprinted next year prints what it printed the day it was issued.
   */
  protected readonly age = computed(() =>
    ageOnVisit(this.report().patient.dateOfBirth, this.report().visit.createdAt, this.blockLang()),
  );

  /**
   * A border round every label and every value: the block prints as a table,
   * two label–value pairs to a row in the order the grid reads, its lines
   * collapsed to one, in the style and colour chosen.
   */
  protected readonly bordered = computed(() => this.body().patientBorder);
  protected readonly blockClass = computed(() => (this.bordered() ? BORDERED : PLAIN));

  protected readonly blockStyle = computed(() =>
    textStyle(this.body().patientValueFontSize, this.body().patientValueBold),
  );
  private readonly cellBorder = computed(() => {
    const body = this.body();
    return { border: `1px ${body.patientBorderStyle} ${body.patientBorderColor}` };
  });
  protected readonly valueCellStyle = computed<Record<string, string>>(() => ({
    ...this.cellBorder(),
    ...this.alignStyle(),
  }));
  protected readonly labelCellStyle = computed<Record<string, string>>(() => ({
    ...this.cellBorder(),
    ...this.patientLabelStyle(),
    ...this.alignStyle(),
  }));

  /** Every line of the block, in the order it prints — what the bordered table lays out. */
  protected readonly entries = computed<PatientEntry[]>(() => {
    const report = this.report();
    const own = this.labels();
    const other = this.secondLabels();
    const entry = (key: PatientEntry['key'], label: keyof typeof own, value: unknown): PatientEntry => ({
      key,
      label: own[label],
      second: other ? other[label] : null,
      value: String(value ?? ''),
    });
    const list: PatientEntry[] = [
      entry('patient', 'patient', report.patient.name),
      entry('visitCode', 'visitCode', report.visit.code),
      entry('patientCode', 'patientCode', report.patient.code),
      entry(
        'date',
        'date',
        report.visit.createdAt ? formatDate(report.visit.createdAt, this.dates().dateTime, 'en-US') : '',
      ),
      {
        key: 'sexAge',
        label: `${own.sex} / ${own.age}`,
        second: other ? `${other.sex} / ${other.age}` : null,
        value: `${this.sex(report.patient.gender)} / ${this.age() || '—'}`,
      },
    ];
    list.push(entry('referringDoctor', 'referringDoctor', this.referredBy()));
    if (report.patient.insuranceCard) list.push(entry('insuranceCard', 'insuranceCard', report.patient.insuranceCard));
    return list;
  });
  /** Two pairs to a row — the grid's two columns, read the same way. */
  protected readonly entryRows = computed(() => {
    const list = this.entries();
    const rows: PatientEntry[][] = [];
    for (let i = 0; i < list.length; i += 2) rows.push(list.slice(i, i + 2));
    return rows;
  });
  protected readonly patientLabelStyle = computed(() =>
    textStyle(this.body().patientLabelFontSize, this.body().patientLabelBold),
  );
  /** The block's alignment, written only when it is not the default `start`. */
  private readonly alignStyle = computed<Record<string, string>>(() => {
    const align = this.body().patientAlign;
    const style: Record<string, string> = {};
    if (align && align !== 'start') style['text-align'] = align;
    return style;
  });

  protected readonly patientRowStyle = computed<Record<string, string>>(() => {
    const body = this.body();
    const line: Record<string, string> = body.patientRowBorder
      ? { 'border-bottom': `1px ${body.patientRowBorderStyle} ${body.patientRowBorderColor}`, 'padding-bottom': '2px' }
      : {};
    return { ...line, ...this.alignStyle() };
  });

  /**
   * The visit number's bars, when the template prints them. Null for a code
   * outside Code 128B — the block then prints no barcode rather than a partial
   * one a scanner would misread.
   */
  protected readonly visitBars = computed(() =>
    this.body().patientBarcode ? code128Bars(this.report().visit.code ?? '') : null,
  );
  /** In a column of its own beside the block, with the number under it. */
  protected readonly sideBars = computed(() =>
    this.body().patientBarcodePlacement === 'value' ? null : this.visitBars(),
  );
  /**
   * In the visit number's own line, as tall as that line's text (`em`), so it
   * grows with the value size chosen and the block keeps its height.
   */
  protected readonly valueBars = computed(() => {
    const symbol = this.body().patientBarcodePlacement === 'value' ? this.visitBars() : null;
    return symbol ? { ...symbol, widthMm: Math.round(symbol.width * INLINE_MODULE_MM * 10) / 10 } : null;
  });

  /**
   * The QR that opens these results on the patient's phone — at the block's
   * far end, after the barcode, whenever the report carries one. The server
   * decides (`access.qr`): none on a laboratory's own server, none where the
   * laboratory turned it off.
   */
  protected readonly qr = computed(() => this.report().access?.qr ?? null);

  /**
   * Who referred the patient — always printed: a visit no doctor referred says
   * OP rather than leaving the line out, which read as a field forgotten. A name
   * typed without a title prints with «ا.د» (`doctorTitle` — display only, the
   * record keeps the name as typed).
   */
  protected readonly referredBy = computed(
    () => doctorTitle(this.report().visit.referringDoctor) || this.labels().noReferral,
  );

  protected sex(gender: string): string {
    return sexWord(this.blockLang(), gender);
  }
}
