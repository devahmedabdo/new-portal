/**
 * The CODE a parameter is suggested when somebody names one — `PLT` for
 * Platelet Count, `MCV` for Mean Corpuscular Volume.
 *
 * ## Why this exists
 *
 * A parameter's code used to be taken from the analysis it was created under,
 * and a laboratory's analyses are coded by a generator (`TD-00001`). So the
 * catalogue filled with readings called `TD-00001`, and the code is not a
 * hidden key: a formula names it (`(TD-00001 / TD-00002) * 100`), a report can
 * print it, and an import matches on it. A number is unreadable in all three.
 *
 * ## What it produces
 *
 * A suggestion, never a decision. Every screen fills an EMPTY code field with
 * it and leaves whatever the operator typed alone — and the server still has
 * the last word, since a code is unique and a clash comes back as
 * `422 code: alreadyExists`.
 *
 * Three rules, in order:
 *
 *  1. A **known analyte** wins. `Platelet Count` is `PLT` and nothing derivable
 *     from those letters would be: the abbreviations laboratories print are
 *     conventions, not contractions, and a table of the common ones is the only
 *     way to produce them. The name is matched whole first, then word by word,
 *     longest phrase first, so `Absolute Neutrophil Count` finds `neutrophil`.
 *  2. A **multi-word name** becomes its initials — `Complete Blood Count` →
 *     `CBC`. A word carrying digits is taken whole, so `Vitamin B12` is `VB12`
 *     rather than `VB`.
 *  3. A **single word** becomes its first three letters — `Albumin` → `ALB`.
 *
 * Everything comes back upper-cased and stripped to `[A-Z0-9_%.-]`, which is
 * what both APIs accept and what both code fields validate.
 */

/**
 * The abbreviations a laboratory prints, keyed by the analyte's English name.
 *
 * Deliberately short: it covers the readings a general laboratory reports every
 * day — a blood count, a chemistry panel, the common hormones and markers —
 * because those are the ones where a derived code would be both wrong and
 * noticed. Anything else gets a plausible suggestion from the rules above and
 * an operator who can change it.
 *
 * Keyed in lower case and matched as whole words.
 */
const KNOWN_CODES: ReadonlyArray<readonly [string, string]> = [
  // ----- blood count -----
  ['complete blood count', 'CBC'],
  ['white blood cells', 'WBC'],
  ['white blood cell', 'WBC'],
  ['red blood cells', 'RBC'],
  ['red blood cell', 'RBC'],
  ['haemoglobin', 'HGB'],
  ['hemoglobin', 'HGB'],
  ['haematocrit', 'HCT'],
  ['hematocrit', 'HCT'],
  ['platelet', 'PLT'],
  ['platelets', 'PLT'],
  ['mean corpuscular volume', 'MCV'],
  ['mean corpuscular haemoglobin concentration', 'MCHC'],
  ['mean corpuscular hemoglobin concentration', 'MCHC'],
  ['mean corpuscular haemoglobin', 'MCH'],
  ['mean corpuscular hemoglobin', 'MCH'],
  ['red cell distribution width', 'RDW'],
  ['mean platelet volume', 'MPV'],
  ['neutrophil', 'NEUT'],
  ['neutrophils', 'NEUT'],
  ['lymphocyte', 'LYM'],
  ['lymphocytes', 'LYM'],
  ['monocyte', 'MONO'],
  ['monocytes', 'MONO'],
  ['eosinophil', 'EOS'],
  ['eosinophils', 'EOS'],
  ['basophil', 'BASO'],
  ['basophils', 'BASO'],
  ['reticulocyte', 'RETIC'],
  ['erythrocyte sedimentation rate', 'ESR'],

  // ----- chemistry -----
  ['glucose', 'GLU'],
  ['fasting blood sugar', 'FBS'],
  ['random blood sugar', 'RBS'],
  ['glycated haemoglobin', 'HBA1C'],
  ['glycated hemoglobin', 'HBA1C'],
  ['urea', 'UREA'],
  ['blood urea nitrogen', 'BUN'],
  ['creatinine', 'CREA'],
  ['uric acid', 'UA'],
  ['total protein', 'TP'],
  ['albumin', 'ALB'],
  ['total bilirubin', 'TBIL'],
  ['direct bilirubin', 'DBIL'],
  ['bilirubin', 'BIL'],
  ['alanine aminotransferase', 'ALT'],
  ['aspartate aminotransferase', 'AST'],
  ['alkaline phosphatase', 'ALP'],
  ['gamma glutamyl transferase', 'GGT'],
  ['lactate dehydrogenase', 'LDH'],
  ['creatine kinase', 'CK'],
  ['amylase', 'AMY'],
  ['lipase', 'LIP'],
  ['cholesterol', 'CHOL'],
  ['triglycerides', 'TG'],
  ['triglyceride', 'TG'],
  ['calcium', 'CA'],
  ['phosphorus', 'PHOS'],
  ['magnesium', 'MG'],
  ['sodium', 'NA'],
  ['potassium', 'K'],
  ['chloride', 'CL'],
  ['bicarbonate', 'HCO3'],
  ['iron', 'FE'],
  ['ferritin', 'FERR'],
  ['total iron binding capacity', 'TIBC'],

  // ----- hormones and markers -----
  ['thyroid stimulating hormone', 'TSH'],
  ['c reactive protein', 'CRP'],
  ['prostate specific antigen', 'PSA'],
  ['prothrombin time', 'PT'],
  ['partial thromboplastin time', 'PTT'],
  ['international normalized ratio', 'INR'],
  ['international normalised ratio', 'INR'],
  ['vitamin d', 'VITD'],
  ['vitamin b12', 'VITB12'],
  ['testosterone', 'TESTO'],
  ['progesterone', 'PROG'],
  ['prolactin', 'PRL'],
  ['cortisol', 'CORT'],
  ['insulin', 'INS'],
  ['ferritin', 'FERR'],
];

/** Words that carry no letters into an abbreviation. */
const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'for',
  'in',
  'of',
  'on',
  'the',
  'to',
  'with',
]);

/** Lower case, punctuation as spaces, single-spaced. */
function normalise(name: string): string {
  return String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Upper case, and only the characters both code fields accept. */
function clean(code: string): string {
  return String(code ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9_%.-]/g, '');
}

/**
 * The known abbreviation for a name, or `''`.
 *
 * Whole name first, so `Platelet Count` is not read as the `count` of
 * something; then the longest known phrase that appears in it as whole words,
 * so `Absolute Neutrophil Count` is `NEUT` and not the initials `ANC`.
 */
function knownCode(normalised: string): string {
  if (!normalised) return '';

  for (const [phrase, code] of KNOWN_CODES) {
    if (phrase === normalised) return code;
  }

  const matches = KNOWN_CODES.filter(([phrase]) =>
    new RegExp(`(^| )${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`).test(normalised),
  );
  if (!matches.length) return '';

  return matches.reduce((longest, entry) =>
    entry[0].length > longest[0].length ? entry : longest,
  )[1];
}

/**
 * The code to suggest for a parameter named `name`, or `''` when the name says
 * nothing yet.
 *
 * Arabic names come back empty on purpose: a code lives in formulas and in
 * imports, both of which are ASCII, and an Arabic-only name has nothing to
 * derive one from. The screen leaves the field for the operator instead of
 * filling it with something unusable.
 */
export function suggestParameterCode(name: string | null | undefined): string {
  const normalised = normalise(name ?? '');
  if (!normalised) return '';

  const known = knownCode(normalised);
  if (known) return known;

  const words = normalised.split(' ').filter((word) => !STOP_WORDS.has(word));
  if (!words.length) return '';

  if (words.length > 1) {
    // Initials — but a word carrying digits is taken whole, so `Vitamin B12`
    // is `VB12` rather than a `VB` that names nothing.
    const initials = words
      .map((word) => (/\d/.test(word) ? word : word[0]))
      .join('')
      .slice(0, 6);
    return clean(initials);
  }

  return clean(words[0].slice(0, 3));
}
