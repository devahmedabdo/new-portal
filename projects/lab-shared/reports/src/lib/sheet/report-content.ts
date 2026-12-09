import { ReportCultureLayout, ReportLanguage, ReportParameter, ReportTest, VisitReport } from '../report-design.models';
import { CULTURE_WORDS, cultureHtml, cultureOrganisms } from './report-culture';
import { FLAG_COLOUR } from './report-dictionary';
import { histogramMarkup } from './histogram/report-histogram';

/**
 * An analysis's report WRITTEN by the laboratory, with the readings filled in.
 *
 * The other layouts arrange the same list of readings, and some analyses are
 * not a list at all: a semen analysis with its own wording, a microbiology
 * report that names two organisms in a sentence. Writing a component for each
 * does not scale past the first two — a laboratory with twenty of them cannot
 * wait for twenty deployments — so the wording is TEXT the laboratory writes,
 * and the print fills the values in.
 *
 * ## What can be written
 *
 * ```
 *   {{MCV}}          the reading's value
 *   {{MCV.unit}}     its unit
 *   {{MCV.range}}    the interval it was flagged against
 *   {{MCV.flag}}     its reading — H, L, Positive…
 *   {{MCV.name}}     what the analysis calls it
 *   {{MCV.colored}}  the value in its flag's colour: high red, low blue, critical purple
 *   {{test.name}}    the analysis
 *   {{patient.name}} {{patient.code}} {{patient.sex}} {{patient.age}}
 *   {{visit.code}}   {{visit.date}}
 *   {{image}}        the picture attached to the result
 *   {{image.2}}      the second one, and so on
 *   {{images}}       all of them, one under the other, with their captions
 *   {{culture}}            a culture's result and sensitivities, in the template's layout
 *   {{culture.growth}}     what grew — "No growth", "Growth"
 *   {{culture.organisms}}  the organisms grown — "Escherichia coli · Enterococcus faecalis"
 *   {{histogram.wbc}}  the analyser's WBC histogram, in the sheet's frame — and .rbc, .plt
 *   {{histograms}}     all of them, one under the other
 *   {{#PDW}} … {{/PDW}}  what is between, only when the analysis HAS that reading with a value
 * ```
 *
 * The block (2026-12-09) is what lets one design serve every laboratory: a row
 * for PDW wrapped in it prints where the blood count measures PDW, and simply is
 * not there where it does not — a count imported before the library had PDW, or
 * a 3-part analyser that leaves basophils empty — instead of `{{PDW}}` printed.
 *
 * A picture the writer PLACES is not also printed in the pictures column: the
 * same photograph twice on one report is worse than either choice on its own.
 * Name no image and the column prints exactly as it did. Histograms the same
 * (2026-12-09): name one, and none goes to the column.
 *
 * A histogram the result has NOT got prints nothing — unlike every other
 * placeholder (below). A blood count typed by hand, or off an analyser that
 * sends none, has no histogram, and the same template must read right on it.
 *
 * A code is matched case-insensitively, so `{{mcv}}` and `{{MCV}}` are the same
 * reading — a laboratory writing a template should not have to remember which
 * case the catalogue used.
 *
 * ## What an unknown placeholder does
 *
 * It is left ON THE PAGE, exactly as written. The alternative — printing
 * nothing — turns a typo into a blank space on a patient's report, and a blank
 * space is indistinguishable from a reading the analyser did not produce.
 * Visible, it is fixed in the designer's preview in seconds.
 */
export interface ReportContentContext {
  test: ReportTest;
  /** The tallest a placed picture prints, in millimetres — the template's own setting. */
  imageMaxHeight?: number;
  report: Pick<VisitReport, 'patient' | 'visit'>;
  /** The patient's age as the sheet prints it, already formatted in the report's language. */
  age?: string;
  /** Sex, already in the report's language. */
  sex?: string;
  /** The visit date, already formatted. */
  date?: string;
  /** The reference interval, composed exactly as the table column composes it. */
  rangeOf: (parameter: ReportParameter) => string;
  /** The flag's letter or word, as the table's flag column prints it. */
  flagOf: (flag: string | null | undefined) => string;
  /** How `{{culture}}` lays a culture out, and in which language — the template's settings. */
  culture?: { layout?: ReportCultureLayout; mic?: boolean; language?: ReportLanguage };
}

const FIELD = /^([A-Za-z0-9%_.\-]+?)(?:\.(unit|range|flag|name|colored))?$/;
/** `image`, `image.3`, `images` — the pictures attached to the result. */
const IMAGE = /^images?(?:\.(\d+))?$/i;
/** `histograms`, `histogram.wbc` / `.rbc` / `.plt` — the analyser's curves. */
const HISTOGRAM = /^histograms?(?:\.(wbc|rbc|plt))?$/i;

/** A value going into markup: the src is ours, the caption is a laboratory's. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Every reading of the analysis, keyed by code — and by name, for one with no code. */
function readings(test: ReportTest): Map<string, ReportParameter> {
  const byKey = new Map<string, ReportParameter>();
  for (const parameter of test.parameters ?? []) {
    const key = (parameter.code ?? parameter.name ?? '').trim().toUpperCase();
    if (key && !byKey.has(key)) byKey.set(key, parameter);
    // The absolute half of a pair is a reading of its own to whoever writes the
    // template — it has a code and a value like any other.
    const pair = parameter.absolute;
    const pairKey = (pair?.code ?? pair?.name ?? '').trim().toUpperCase();
    if (pair && pairKey && !byKey.has(pairKey)) byKey.set(pairKey, pair as ReportParameter);
  }
  return byKey;
}

/**
 * The written report with its placeholders filled in.
 *
 * Pure, and takes its formatting from the caller rather than repeating it: the
 * reference interval and the flag are composed by the same functions the table
 * columns use, so `{{MCV.range}}` and the range column can never disagree.
 */
export function fillReportContent(content: string, context: ReportContentContext): string {
  if (!content) return '';
  const values = readings(context.test);
  const { patient, visit } = context.report;

  const fixed: Record<string, string | undefined> = {
    'TEST.NAME': context.test.name,
    'TEST.CODE': context.test.code ?? '',
    'TEST.METHOD': context.test.method ?? '',
    'PATIENT.NAME': patient?.name,
    'PATIENT.CODE': patient?.code,
    'PATIENT.SEX': context.sex,
    'PATIENT.AGE': context.age,
    'VISIT.CODE': visit?.code,
    'VISIT.DATE': context.date,
    // A culture's result, wherever the writer places it; nothing on an analysis
    // that is not one, which has no result of that kind to show.
    CULTURE: cultureHtml(context.test.culture, context.culture),
    'CULTURE.GROWTH': context.test.culture?.growth
      ? CULTURE_WORDS[context.culture?.language ?? 'en'].growth[context.test.culture.growth]
      : '',
    'CULTURE.ORGANISMS': cultureOrganisms(context.test.culture),
  };

  const images = context.test.images ?? [];
  const height = context.imageMaxHeight ? `max-height:${context.imageMaxHeight}mm;` : '';
  const picture = (image: { src: string; caption?: string | null }): string =>
    `<figure style="margin:0 0 8px"><img src="${escapeHtml(image.src)}" alt="" ` +
    `style="display:block;max-width:100%;${height}object-fit:contain">` +
    (image.caption
      ? `<figcaption style="font-size:0.75em;opacity:0.7">${escapeHtml(image.caption)}</figcaption>`
      : '') +
    '</figure>';

  const histograms = context.test.histograms ?? [];

  // `{{#CODE}} … {{/CODE}}` first: kept only for a reading with a value, then
  // filled like the rest. Not nested — a row is the unit a design hides.
  const present = (code: string) => {
    const reading = values.get(code.trim().toUpperCase());
    return reading != null && String(reading.value ?? '').trim() !== '';
  };
  content = content.replace(
    /\{\{\s*#\s*([^{}\s]+?)\s*\}\}([\s\S]*?)\{\{\s*\/\s*\1\s*\}\}/gi,
    (_whole, code: string, inner: string) => (present(code) ? inner : ''),
  );

  return content.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (whole, token: string) => {
    const key = token.trim().toUpperCase();
    if (key in fixed) return fixed[key] ?? '';

    const asHistogram = HISTOGRAM.exec(token.trim());
    if (asHistogram) {
      const kind = asHistogram[1]?.toLowerCase();
      // `histograms` — every one; `histogram` alone names none, so it is left as typed.
      if (!kind) return /^histograms$/i.test(token.trim()) ? histograms.map((h) => histogramMarkup(h)).join('') : whole;
      const histogram = histograms.find((h) => h.kind === kind);
      // None on this result (typed by hand, an analyser that sends none): nothing, not the placeholder.
      return histogram ? histogramMarkup(histogram) : '';
    }

    const asImage = IMAGE.exec(token.trim());
    if (asImage) {
      // `images` — every one of them. `image` / `image.2` — that one, counted
      // from 1, as somebody writing a template counts.
      if (!asImage[1] && /^images$/i.test(token.trim())) return images.map(picture).join('');
      const image = images[asImage[1] ? Number(asImage[1]) - 1 : 0];
      // Left on the page like any other unknown: a picture that is not there
      // and a placeholder that printed nothing look identical on paper.
      return image ? picture(image) : whole;
    }

    const match = FIELD.exec(token.trim());
    if (!match) return whole;
    const [, code, field] = match;
    const reading = values.get(code.trim().toUpperCase());
    // Unknown: left on the page rather than printed as a blank, which on a
    // patient's report reads as a result the analyser did not produce.
    if (!reading) return whole;

    switch (field) {
      case 'unit':
        return reading.unit ?? '';
      case 'range':
        return context.rangeOf(reading);
      case 'flag':
        return context.flagOf(reading.flag);
      case 'name':
        return reading.reportKey || reading.name;
      case 'colored': {
        // The value in its flag's colour — the table's flag column's: high red,
        // low blue, critical purple and bold. A normal one prints as it is.
        const value = reading.value ?? '';
        const colour = reading.flag ? FLAG_COLOUR[reading.flag] : undefined;
        if (!colour || !value) return value;
        const bold = reading.flag?.startsWith('critical') ? ';font-weight:bold' : '';
        return `<span style="color:${colour}${bold}">${value}</span>`;
      }
      default:
        return reading.value ?? '';
    }
  });
}
