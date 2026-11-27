/**
 * The clinical questions a test can ask at reception — "is the patient
 * fasting?" for a glucose, "on blood thinners?" for a PT — and what each
 * answer looks like.
 *
 * A fixed vocabulary, like the tubes: a test lists the KEYS it asks
 * (`clinicalQuestions`), and a visit asks each key once, however many of its
 * tests want it, and stores the answers by key (`clinicalAnswers`). One
 * wording per question is what makes two visits' answers comparable, and it
 * is what lets a glucose and a lipid profile on the same visit ask about
 * fasting only once.
 *
 * The keys, kinds, bounds and choice values mirror
 * `libs/shared/src/labs/clinical-questions.ts` on the API, which validates
 * answers against them. The wording lives here, as a bilingual pair rather
 * than translation keys, for the reason the tube names do: it is catalogue
 * vocabulary shared by the dashboard and the portal. Render with `| localized`.
 *
 * Pregnancy, its trimester, menopause and the cycle phase are deliberately
 * absent: they decide which reference interval applies, and the visit already
 * records them in their own card, where they are used.
 */

export type ClinicalQuestionKey =
  | 'fasting'
  | 'anticoagulant'
  | 'previousInfection'
  | 'vaccinated'
  | 'antiviralTherapy'
  | 'antibiotics'
  | 'acidSuppressants'
  | 'diabetesTreatment'
  | 'thyroidMedication'
  | 'biotin'
  | 'hormoneTherapy'
  | 'corticosteroids'
  | 'ironSupplements'
  | 'recentTransfusion'
  | 'lastDoseHours'
  | 'currentMedications'
  | 'clinicalIndication';

export interface LocalizedLabel {
  ar: string;
  en: string;
}

/** What is asked once a yes/no question is answered yes — never on a no. */
export type ClinicalFollowUp =
  | { kind: 'number'; label: LocalizedLabel; unit: LocalizedLabel; min: number; max: number }
  | { kind: 'choice'; label: LocalizedLabel; options: readonly { value: string; label: LocalizedLabel }[] }
  | { kind: 'text'; label: LocalizedLabel };

export type ClinicalQuestion =
  | { key: ClinicalQuestionKey; kind: 'yesNo'; label: LocalizedLabel; followUp?: ClinicalFollowUp }
  | { key: ClinicalQuestionKey; kind: 'number'; label: LocalizedLabel; unit: LocalizedLabel; min: number; max: number };

/** One answer as a visit stores it — `value` is the yes/no, or the number asked for. */
export interface ClinicalAnswer {
  key: ClinicalQuestionKey;
  value: boolean | number;
  /** The follow-up: hours, the drug chosen, or what was typed. Only after a yes. */
  detail?: number | string;
}

/** The longest typed follow-up the API keeps — mirrors `MAX_CLINICAL_TEXT`. */
export const MAX_CLINICAL_TEXT = 200;

const HOURS: LocalizedLabel = { ar: 'ساعة', en: 'h' };
const WHICH_DRUG: LocalizedLabel = { ar: 'اسم الدواء', en: 'Which drug' };
const OTHER = { value: 'other', label: { ar: 'أخرى', en: 'Other' } };

/** In the order a visit asks them: the ones that change how a sample is read first. */
export const CLINICAL_QUESTIONS: readonly ClinicalQuestion[] = [
  {
    key: 'fasting',
    kind: 'yesNo',
    label: { ar: 'هل المريض صائم؟', en: 'Is the patient fasting?' },
    followUp: { kind: 'number', label: { ar: 'عدد ساعات الصيام', en: 'Hours fasted' }, unit: HOURS, min: 0, max: 72 },
  },
  {
    key: 'anticoagulant',
    kind: 'yesNo',
    label: { ar: 'هل يتناول أدوية سيولة الدم؟', en: 'On blood thinners?' },
    followUp: {
      kind: 'choice',
      label: { ar: 'الدواء', en: 'Which drug' },
      options: [
        { value: 'warfarin', label: { ar: 'وارفارين', en: 'Warfarin' } },
        { value: 'heparin', label: { ar: 'هيبارين', en: 'Heparin' } },
        { value: 'lmwh', label: { ar: 'هيبارين منخفض الوزن الجزيئي (إينوكسابارين)', en: 'Low-molecular-weight heparin (enoxaparin)' } },
        { value: 'doac', label: { ar: 'مضادات التخثر الفموية (ريفاروكسابان، أبيكسابان، دابيجاتران)', en: 'Oral anticoagulant (rivaroxaban, apixaban, dabigatran)' } },
        { value: 'antiplatelet', label: { ar: 'مضادات الصفائح (أسبرين، كلوبيدوجريل)', en: 'Antiplatelet (aspirin, clopidogrel)' } },
        OTHER,
      ],
    },
  },
  {
    key: 'previousInfection',
    kind: 'yesNo',
    label: { ar: 'هل أُصيب بهذا المرض من قبل؟', en: 'Infected or diagnosed with it before?' },
    followUp: { kind: 'text', label: { ar: 'بأي مرض، ومتى؟', en: 'With what, and when?' } },
  },
  {
    key: 'vaccinated',
    kind: 'yesNo',
    label: { ar: 'هل تلقّى التطعيم ضده؟', en: 'Vaccinated against it?' },
    followUp: { kind: 'text', label: { ar: 'أي تطعيم، ومتى؟', en: 'Which vaccine, and when?' } },
  },
  {
    key: 'antiviralTherapy',
    kind: 'yesNo',
    label: { ar: 'هل يتلقى علاجًا مضادًا للفيروسات؟', en: 'On antiviral treatment?' },
    followUp: { kind: 'text', label: WHICH_DRUG },
  },
  {
    key: 'antibiotics',
    kind: 'yesNo',
    label: { ar: 'هل تناول مضادًا حيويًا خلال آخر أسبوعين؟', en: 'Antibiotics in the last two weeks?' },
    followUp: { kind: 'text', label: WHICH_DRUG },
  },
  {
    key: 'acidSuppressants',
    kind: 'yesNo',
    label: {
      ar: 'هل تناول أدوية الحموضة (مثل أوميبرازول) خلال آخر أسبوعين؟',
      en: 'Stomach-acid medicine (e.g. omeprazole) in the last two weeks?',
    },
  },
  {
    key: 'diabetesTreatment',
    kind: 'yesNo',
    label: { ar: 'هل يتلقى علاجًا للسكري؟', en: 'On treatment for diabetes?' },
    followUp: {
      kind: 'choice',
      label: { ar: 'العلاج', en: 'Treatment' },
      options: [
        { value: 'insulin', label: { ar: 'إنسولين', en: 'Insulin' } },
        { value: 'tablets', label: { ar: 'أقراص', en: 'Tablets' } },
        { value: 'both', label: { ar: 'إنسولين وأقراص', en: 'Insulin and tablets' } },
      ],
    },
  },
  {
    key: 'thyroidMedication',
    kind: 'yesNo',
    label: { ar: 'هل يتناول أدوية للغدة الدرقية؟', en: 'On thyroid medication?' },
    followUp: {
      kind: 'choice',
      label: { ar: 'الدواء', en: 'Which drug' },
      options: [
        { value: 'levothyroxine', label: { ar: 'هرمون الغدة (ليفوثيروكسين)', en: 'Thyroid hormone (levothyroxine)' } },
        { value: 'antithyroid', label: { ar: 'مضاد للغدة (كاربيمازول، ميثيمازول)', en: 'Antithyroid (carbimazole, methimazole)' } },
        OTHER,
      ],
    },
  },
  {
    key: 'biotin',
    kind: 'yesNo',
    label: {
      ar: 'هل يتناول البيوتين (فيتامين B7) أو فيتامينات الشعر والأظافر؟',
      en: 'Taking biotin (vitamin B7) or hair-and-nail vitamins?',
    },
  },
  {
    key: 'hormoneTherapy',
    kind: 'yesNo',
    label: { ar: 'هل تتناول علاجًا هرمونيًا أو حبوب منع الحمل؟', en: 'On hormone therapy or the contraceptive pill?' },
    followUp: { kind: 'text', label: WHICH_DRUG },
  },
  {
    key: 'corticosteroids',
    kind: 'yesNo',
    label: { ar: 'هل يتناول الكورتيزون؟', en: 'On corticosteroids (cortisone)?' },
  },
  {
    key: 'ironSupplements',
    kind: 'yesNo',
    label: { ar: 'هل يتناول مكملات الحديد؟', en: 'Taking iron supplements?' },
  },
  {
    key: 'recentTransfusion',
    kind: 'yesNo',
    label: { ar: 'هل نُقل له دم خلال آخر ثلاثة أشهر؟', en: 'Blood transfusion in the last three months?' },
  },
  {
    key: 'lastDoseHours',
    kind: 'number',
    label: { ar: 'عدد الساعات منذ آخر جرعة', en: 'Hours since the last dose' },
    unit: HOURS,
    min: 0,
    max: 168,
  },
  // The two any test may ask, after the ones that change how a sample is read.
  {
    key: 'currentMedications',
    kind: 'yesNo',
    label: { ar: 'هل يتناول أدوية بانتظام؟', en: 'Taking any regular medication?' },
    followUp: { kind: 'text', label: { ar: 'أي أدوية؟', en: 'Which medicines?' } },
  },
  {
    key: 'clinicalIndication',
    kind: 'yesNo',
    label: {
      ar: 'هل يوجد تشخيص مبدئي أو سبب طبي لطلب التحليل؟',
      en: 'Is there a provisional diagnosis or clinical reason for the test?',
    },
    followUp: { kind: 'text', label: { ar: 'التشخيص أو السبب', en: 'Diagnosis or reason' } },
  },
];

export const CLINICAL_QUESTION_KEYS: readonly ClinicalQuestionKey[] = CLINICAL_QUESTIONS.map((question) => question.key);

const BY_KEY = new Map<string, ClinicalQuestion>(CLINICAL_QUESTIONS.map((question) => [question.key, question]));

/** One question by its key — null for a key this version does not know. */
export function clinicalQuestion(key: string | null | undefined): ClinicalQuestion | null {
  return key ? (BY_KEY.get(key) ?? null) : null;
}

/**
 * What a visit asks: every key any of its tests asks, plus any it has already
 * answered — so nothing recorded is hidden when a test is taken off — once
 * each, in the list's own order, skipping keys this version does not know.
 */
export function questionsAsked(
  perTest: readonly (readonly string[] | null | undefined)[],
  answered: readonly string[] = [],
): ClinicalQuestion[] {
  const keys = new Set<string>(answered);
  for (const keysOfTest of perTest) for (const key of keysOfTest ?? []) keys.add(key);
  return CLINICAL_QUESTIONS.filter((question) => keys.has(question.key));
}

/**
 * The answers worth saving, in the list's order: a number question left blank
 * is no answer, and a follow-up is kept only after a yes and only when filled
 * in — a blank one is no detail, never a zero or an empty string.
 */
export function cleanAnswers(answers: readonly Partial<ClinicalAnswer>[] | null | undefined): ClinicalAnswer[] {
  const byKey = new Map((answers ?? []).filter((answer) => answer?.key).map((answer) => [answer.key!, answer]));
  const clean: ClinicalAnswer[] = [];
  for (const question of CLINICAL_QUESTIONS) {
    const answer = byKey.get(question.key);
    if (!answer) continue;

    if (question.kind === 'number') {
      const value = toNumber(answer.value);
      if (value !== null) clean.push({ key: question.key, value });
      continue;
    }

    const yes = answer.value === true;
    const kept: ClinicalAnswer = { key: question.key, value: yes };
    const followUp = question.followUp;
    if (yes && followUp) {
      if (followUp.kind === 'number') {
        const detail = toNumber(answer.detail);
        if (detail !== null) kept.detail = detail;
      } else {
        const detail = typeof answer.detail === 'string' ? answer.detail.trim() : '';
        if (detail) kept.detail = followUp.kind === 'text' ? detail.slice(0, MAX_CLINICAL_TEXT) : detail;
      }
    }
    clean.push(kept);
  }
  return clean;
}

/**
 * What a visit saves for the questions it asks: each one's answer, and a
 * yes/no nobody touched as the "no" its switch shows — the screen and the
 * record must say the same thing. A number left blank stays unanswered.
 * Answers to questions no longer asked (a test taken off) are dropped.
 */
export function answersFor(
  questions: readonly ClinicalQuestion[],
  answers: readonly Partial<ClinicalAnswer>[] | null | undefined,
): ClinicalAnswer[] {
  const given = new Map(cleanAnswers(answers).map((answer) => [answer.key, answer]));
  const saved: ClinicalAnswer[] = [];
  for (const question of questions) {
    const answer = given.get(question.key);
    if (answer) saved.push(answer);
    else if (question.kind === 'yesNo') saved.push({ key: question.key, value: false });
  }
  return saved;
}

/** The label of a choice follow-up's value — null for a value this version does not offer. */
export function followUpChoice(question: ClinicalQuestion, value: unknown): LocalizedLabel | null {
  if (question.kind !== 'yesNo' || question.followUp?.kind !== 'choice') return null;
  return question.followUp.options.find((option) => option.value === value)?.label ?? null;
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
