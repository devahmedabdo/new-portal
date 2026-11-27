/**
 * The tubes a laboratory draws into — what each is called, and the colour of
 * its cap.
 *
 * A test names the tubes it can be RUN FROM (serum or heparin plasma, say), and
 * a visit draws one tube per distinct choice its tests make. The codes mirror
 * `libs/shared/src/labs/tubes.ts` on the API, which validates them; the names
 * and colours live here because the server renders no labels.
 *
 * The names are a bilingual pair rather than translation keys on purpose: this
 * is catalogue vocabulary shared by the dashboard and the portal, and one table
 * beats the same seventeen names copied into four bundles. Render with
 * `| localized`.
 *
 * The colour is the cap a phlebotomist reaches for. It is shown on screen — in
 * the picker, the catalogue list and the collection dialog — and never printed:
 * a tube label comes off a monochrome thermal printer, where a coloured dot is
 * a grey one.
 */

export type TubeCode =
  | 'serum'
  | 'plasma_edta'
  | 'plasma_citrate'
  | 'plasma_heparin'
  | 'plasma_fluoride'
  | 'whole_blood_edta'
  | 'esr'
  | 'urine'
  | 'stool'
  | 'csf'
  | 'swab'
  | 'semen'
  | 'sputum'
  | 'body_fluid'
  | 'tissue'
  | 'bone_marrow'
  | 'other';

export interface Tube {
  code: TubeCode;
  /** The cap colour, `#RRGGBB` — a swatch beside the name, never ink on a label. */
  color: string;
  name: { ar: string; en: string };
}

export const TUBES: readonly Tube[] = [
  { code: 'serum', color: '#ca8a04', name: { ar: 'مصل (جل)', en: 'Serum (gel)' } },
  { code: 'plasma_edta', color: '#7c3aed', name: { ar: 'بلازما (EDTA)', en: 'Plasma (EDTA)' } },
  { code: 'plasma_citrate', color: '#2563eb', name: { ar: 'بلازما (سترات)', en: 'Plasma (citrate)' } },
  { code: 'plasma_heparin', color: '#15803d', name: { ar: 'بلازما (هيبارين)', en: 'Plasma (heparin)' } },
  { code: 'plasma_fluoride', color: '#4b5563', name: { ar: 'بلازما (فلوريد)', en: 'Plasma (fluoride)' } },
  { code: 'whole_blood_edta', color: '#9333ea', name: { ar: 'دم كامل (EDTA)', en: 'Whole blood (EDTA)' } },
  { code: 'esr', color: '#111827', name: { ar: 'سرعة الترسيب (سترات)', en: 'ESR (citrate)' } },
  { code: 'urine', color: '#eab308', name: { ar: 'بول', en: 'Urine' } },
  { code: 'stool', color: '#a16207', name: { ar: 'براز', en: 'Stool' } },
  { code: 'csf', color: '#0891b2', name: { ar: 'سائل نخاعي', en: 'CSF' } },
  { code: 'swab', color: '#0d9488', name: { ar: 'مسحة', en: 'Swab' } },
  { code: 'semen', color: '#64748b', name: { ar: 'سائل منوي', en: 'Semen' } },
  { code: 'sputum', color: '#78716c', name: { ar: 'بلغم', en: 'Sputum' } },
  { code: 'body_fluid', color: '#0284c7', name: { ar: 'سائل جسم', en: 'Body fluid' } },
  { code: 'tissue', color: '#be185d', name: { ar: 'نسيج / خزعة', en: 'Tissue / biopsy' } },
  { code: 'bone_marrow', color: '#db2777', name: { ar: 'نخاع عظمي', en: 'Bone marrow' } },
  { code: 'other', color: '#6b7280', name: { ar: 'أخرى', en: 'Other' } },
];

export const TUBE_CODES: readonly TubeCode[] = TUBES.map((tube) => tube.code);

/** At most this many tubes on one test — mirrors the API's `MAX_TEST_TUBES`. */
export const MAX_TEST_TUBES = 6;

const BY_CODE = new Map<string, Tube>(TUBES.map((tube) => [tube.code, tube]));

/** One tube by its code — null for a code this version does not know. */
export function tube(code: string | null | undefined): Tube | null {
  return code ? (BY_CODE.get(code) ?? null) : null;
}

/** A test's tubes, in the order the catalogue lists them, skipping any code no longer known. */
export function tubesOf(codes: readonly string[] | null | undefined): Tube[] {
  return (codes ?? []).map(tube).filter((found): found is Tube => found !== null);
}
