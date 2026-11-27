import type {
  ReportCulture,
  ReportCultureIsolate,
  ReportCultureLayout,
  ReportCultureStage,
  ReportLanguage,
  ReportPreliminary,
  ReportSusceptibility,
} from '../report-design.models';

/**
 * A culture on the printed report — what grew, and what each organism is
 * sensitive and resistant to — laid out for the reader who acts on it: a doctor
 * choosing a drug.
 *
 * The three layouts (`ReportCultureLayout`) are drawn from the same pieces
 * here, so the sheet's rows and the written layout's `{{culture}}` can never
 * say different things.
 */

const ANSWERS: readonly ReportSusceptibility[] = ['S', 'I', 'R'];

/**
 * A mark beside each answer, so the columns read apart on a black-and-white
 * printer as well as in colour: a tick for what works, a cross for what does not.
 */
export const SUSCEPTIBILITY_MARK: Record<ReportSusceptibility, string> = { S: '✓', I: '~', R: '✗' };

/** The ink of an answer's heading, and the wash of its column — both print as greys in black and white. */
export const SUSCEPTIBILITY_INK: Record<ReportSusceptibility, string> = { S: '#15803d', I: '#b45309', R: '#b91c1c' };
export const SUSCEPTIBILITY_WASH: Record<ReportSusceptibility, string> = { S: '#f0fdf4', I: '#fffbeb', R: '#fef2f2' };

/**
 * What a culture prints of its own, in each language a laboratory may choose —
 * constants, like the rest of the report's words: a report prints in the
 * LAB's language whatever the app is showing.
 */
export const CULTURE_WORDS: Record<
  ReportLanguage,
  {
    culture: string;
    organism: string;
    count: string;
    antibiotic: string;
    notTested: string;
    /** "{{n}} organisms isolated". */
    isolated: string;
    growth: Record<ReportCulture['growth'], string>;
    /** Each answer as a word — the table's cells. */
    result: Record<ReportSusceptibility, string>;
    /** Each answer as a column heading — the panels. */
    heading: Record<ReportSusceptibility, string>;
    /** Each answer before its list — "Sensitive to:". */
    list: Record<ReportSusceptibility, string>;
  }
> = {
  en: {
    culture: 'Culture result',
    organism: 'Organism',
    count: 'Colony count',
    antibiotic: 'Antibiotic',
    notTested: 'Sensitivity not performed',
    isolated: '{{n}} organisms isolated',
    growth: {
      no_growth: 'No growth',
      growth: 'Growth',
      normal_flora: 'Normal flora — no pathogens isolated',
      contaminated: 'Contaminated sample — a new sample is advised',
    },
    result: { S: 'Sensitive', I: 'Intermediate', R: 'Resistant' },
    heading: { S: 'Sensitive', I: 'Intermediate', R: 'Resistant' },
    list: { S: 'Sensitive to', I: 'Intermediate to', R: 'Resistant to' },
  },
  ar: {
    culture: 'نتيجة المزرعة',
    organism: 'الميكروب',
    count: 'عدد المستعمرات',
    antibiotic: 'المضاد الحيوي',
    notTested: 'لم يُجرَ اختبار الحساسية',
    isolated: 'عُزل {{n}} ميكروبات',
    growth: {
      no_growth: 'لا يوجد نمو',
      growth: 'يوجد نمو',
      normal_flora: 'فلورا طبيعية — لم تُعزل ميكروبات ممرضة',
      contaminated: 'العينة ملوثة — يُنصح بعينة جديدة',
    },
    result: { S: 'حساس', I: 'متوسط', R: 'مقاوم' },
    heading: { S: 'حساس', I: 'متوسط', R: 'مقاوم' },
    list: { S: 'حساس لـ', I: 'متوسط لـ', R: 'مقاوم لـ' },
  },
};

/**
 * A PRELIMINARY report's words: the band over it, and a sentence for where the
 * culture stood at its latest reading — `{{h}}` the hours since plating,
 * `{{count}}` the colony count noted, if any.
 */
export const PRELIMINARY_WORDS: Record<
  ReportLanguage,
  { label: string; follow: string; stage: Record<ReportCultureStage, string> }
> = {
  en: {
    label: 'Preliminary report',
    follow: 'Final report to follow',
    stage: {
      plated: 'The sample is set up and incubating.',
      no_growth_yet: 'No growth after {{h}} hours of incubation.',
      growth: 'Growth after {{h}} hours{{count}}. Identification and sensitivity are in progress.',
      sensitivity_set: 'An organism is isolated{{count}}; its sensitivity is in progress.',
      note: 'The culture is in progress.',
    },
  },
  ar: {
    label: 'تقرير مبدئي',
    follow: 'التقرير النهائي يتبع',
    stage: {
      plated: 'تم زرع العينة وهي قيد التحضين.',
      no_growth_yet: 'لا يوجد نمو بعد {{h}} ساعة من التحضين.',
      growth: 'يوجد نمو بعد {{h}} ساعة{{count}}. جارٍ التعريف واختبار الحساسية.',
      sensitivity_set: 'تم عزل ميكروب{{count}}، وجارٍ اختبار الحساسية.',
      note: 'المزرعة قيد التنفيذ.',
    },
  },
};

/** The preliminary sentence, in the report's language. */
export function preliminaryText(preliminary: ReportPreliminary, language: ReportLanguage): string {
  const words = PRELIMINARY_WORDS[language] ?? PRELIMINARY_WORDS.en;
  const count = preliminary.count?.trim() ? ` (${preliminary.count.trim()})` : '';
  return (words.stage[preliminary.stage] ?? words.stage.note)
    .replace('{{h}}', String(Math.max(0, Math.round(preliminary.hours ?? 0))))
    .replace('{{count}}', count);
}

/** One antibiotic as it prints: its name, and its MIC where one is shown. */
export interface CultureDrug {
  name: string;
  mic: string | null;
}

/** An organism ready to draw in any of the three layouts. */
export interface CulturePanel {
  organism: string;
  count: string | null;
  note: string | null;
  /** The answers it has any antibiotic under, in S, I, R order — the panel's columns. */
  columns: ReportSusceptibility[];
  /** The panel's rows: one drug per column, or null where that column ran out. */
  rows: (CultureDrug | null)[][];
  /** Each answer's drugs on one line, for `lists`. */
  lists: { answer: ReportSusceptibility; text: string }[];
}

function drugText(drug: CultureDrug): string {
  return drug.mic ? `${drug.name} (MIC ${drug.mic})` : drug.name;
}

/** One organism, its antibiotics grouped by answer in the order entered. */
export function culturePanel(isolate: ReportCultureIsolate, withMic = true): CulturePanel {
  const groups: Record<ReportSusceptibility, CultureDrug[]> = { S: [], I: [], R: [] };
  for (const drug of isolate.antibiotics ?? []) {
    const name = drug.name?.trim();
    if (!name || !groups[drug.result]) continue;
    groups[drug.result].push({ name, mic: withMic ? drug.mic?.trim() || null : null });
  }
  const columns = ANSWERS.filter((answer) => groups[answer].length > 0);
  const depth = Math.max(0, ...columns.map((answer) => groups[answer].length));
  const rows = Array.from({ length: depth }, (_, i) => columns.map((answer) => groups[answer][i] ?? null));
  return {
    organism: isolate.organism?.name ?? '',
    count: isolate.count?.trim() || null,
    note: isolate.note?.trim() || null,
    columns,
    rows,
    lists: columns.map((answer) => ({ answer, text: groups[answer].map(drugText).join(', ') })),
  };
}

/** The organisms a culture names — none unless something grew. */
export function cultureIsolates(culture: ReportCulture | null | undefined): ReportCultureIsolate[] {
  return culture?.growth === 'growth' ? (culture.isolates ?? []) : [];
}

/** One printed row of the antibiogram: an antibiotic, and its answer for each organism. */
export interface AntibiogramRow {
  name: string;
  /** One per organism, in the organisms' order; null where it was not tested on that one. */
  results: (ReportSusceptibility | null)[];
  /** The MIC beside each answer, where the bench measured one. */
  mics: (string | null)[];
}

/**
 * The antibiogram as rows: every antibiotic tested on ANY of the organisms,
 * in the order it was first entered, with a column per organism. Two organisms
 * are read across — which drug works on both — so one table with a column
 * each, rather than a table each. The `table` layout.
 */
export function antibiogram(culture: ReportCulture | null | undefined): AntibiogramRow[] {
  const isolates = cultureIsolates(culture);
  const rows = new Map<string, AntibiogramRow>();
  isolates.forEach((isolate, index) => {
    for (const drug of isolate.antibiotics ?? []) {
      const key = drug.name.trim().toLowerCase();
      if (!key) continue;
      let row = rows.get(key);
      if (!row) {
        row = { name: drug.name.trim(), results: isolates.map(() => null), mics: isolates.map(() => null) };
        rows.set(key, row);
      }
      row.results[index] = drug.result;
      row.mics[index] = drug.mic?.trim() || null;
    }
  });
  return [...rows.values()];
}

/** Whether any organism carries an MIC — only then does the table make room for it. */
export function hasMic(rows: AntibiogramRow[]): boolean {
  return rows.some((row) => row.mics.some((mic) => !!mic));
}

/** "Escherichia coli · Enterococcus faecalis" — `{{culture.organisms}}`. */
export function cultureOrganisms(culture: ReportCulture | null | undefined): string {
  return cultureIsolates(culture).map((isolate) => isolate.organism.name).join(' · ');
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * The culture as markup — `{{culture}}` in a report the laboratory WROTE. The
 * same three layouts as the sheet's rows, from the same pieces, with inline
 * styles: written content is one cell, and carries no classes of ours.
 */
export function cultureHtml(
  culture: ReportCulture | null | undefined,
  options: { layout?: ReportCultureLayout; mic?: boolean; language?: ReportLanguage } = {},
): string {
  if (!culture?.growth) return '';
  const words = CULTURE_WORDS[options.language ?? 'en'];
  const layout = options.layout ?? 'panels';
  const withMic = options.mic !== false;
  const isolates = cultureIsolates(culture);

  let html =
    `<p style="margin:0 0 6px"><span style="opacity:0.65">${escapeHtml(words.culture)}:</span> ` +
    `<strong>${escapeHtml(words.growth[culture.growth])}</strong></p>`;
  if (!isolates.length) return html;

  if (layout === 'table') {
    const rows = antibiogram(culture);
    const head = isolates
      .map((isolate, n) => `<th style="text-align:start;padding:2px 6px"><em>${isolates.length > 1 ? `${n + 1}. ` : ''}${escapeHtml(isolate.organism.name)}</em></th>`)
      .join('');
    const body = rows
      .map(
        (row) =>
          `<tr><td style="padding:2px 6px">${escapeHtml(row.name)}</td>` +
          row.results
            .map((answer, n) =>
              answer
                ? `<td style="padding:2px 6px;background:${SUSCEPTIBILITY_WASH[answer]};${answer === 'R' ? 'font-weight:700;' : ''}">` +
                  `${SUSCEPTIBILITY_MARK[answer]} ${escapeHtml(words.result[answer])}` +
                  (withMic && row.mics[n] ? ` <small style="opacity:0.65">MIC ${escapeHtml(row.mics[n]!)}</small>` : '') +
                  '</td>'
                : '<td style="padding:2px 6px">—</td>',
            )
            .join('') +
          '</tr>',
      )
      .join('');
    return (
      html +
      `<table style="width:100%;border-collapse:collapse"><thead><tr style="border-bottom:1px solid rgba(0,0,0,.3)">` +
      `<th style="text-align:start;padding:2px 6px">${escapeHtml(words.antibiotic)}</th>${head}</tr></thead><tbody>${body}</tbody></table>`
    );
  }

  for (const [n, isolate] of isolates.entries()) {
    const panel = culturePanel(isolate, withMic);
    html +=
      `<div style="margin:8px 0 2px;padding:3px 8px;border-inline-start:4px solid rgba(0,0,0,.7);background:rgba(0,0,0,.04)">` +
      `<strong><em>${isolates.length > 1 ? `${n + 1}. ` : ''}${escapeHtml(panel.organism)}</em></strong>` +
      (panel.count ? ` <span style="opacity:0.7">— ${escapeHtml(words.count)}: ${escapeHtml(panel.count)}</span>` : '') +
      '</div>' +
      (panel.note ? `<p style="margin:0 8px;font-size:0.85em;opacity:0.7">${escapeHtml(panel.note)}</p>` : '');
    if (!panel.columns.length) {
      html += `<p style="margin:2px 8px;opacity:0.65">${escapeHtml(words.notTested)}</p>`;
      continue;
    }
    if (layout === 'lists') {
      html += panel.lists
        .map(
          (line) =>
            `<p style="margin:2px 8px"><strong style="color:${SUSCEPTIBILITY_INK[line.answer]}">` +
            `${SUSCEPTIBILITY_MARK[line.answer]} ${escapeHtml(words.list[line.answer])}:</strong> ${escapeHtml(line.text)}</p>`,
        )
        .join('');
      continue;
    }
    const head = panel.columns
      .map(
        (answer) =>
          `<th style="text-align:start;padding:2px 6px;color:${SUSCEPTIBILITY_INK[answer]};background:${SUSCEPTIBILITY_WASH[answer]}">` +
          `${SUSCEPTIBILITY_MARK[answer]} ${escapeHtml(words.heading[answer])}</th>`,
      )
      .join('');
    const body = panel.rows
      .map(
        (row) =>
          '<tr>' +
          row
            .map(
              (drug, c) =>
                `<td style="padding:2px 6px;background:${SUSCEPTIBILITY_WASH[panel.columns[c]]}">` +
                (drug ? escapeHtml(drug.name) + (drug.mic ? ` <small style="opacity:0.65">MIC ${escapeHtml(drug.mic)}</small>` : '') : '') +
                '</td>',
            )
            .join('') +
          '</tr>',
      )
      .join('');
    html += `<table style="width:100%;border-collapse:collapse;table-layout:fixed"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }
  return html;
}
