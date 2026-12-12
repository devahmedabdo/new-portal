/**
 * A referring doctor's name as it is SHOWN — on screen and on the report — with
 * «ا.د» in front when the name carries no title of its own (the owner,
 * 2026-12-11). Display only: the doctor's record keeps the name exactly as it
 * was typed, so search, the doctors list's matching and the merge of duplicates
 * read the same text as before. Never pass a titled name back to a form.
 *
 * Left as typed:
 * - a name with a title already — «د/ …», «د. …», «د …», «ا.د …», «أ.د/ …»,
 *   «ا د …», «ا.م.د …», «م.د …», «دكتور …», «الأستاذ الدكتور …», «Dr. …»,
 *   «Prof. …»: a LONE Arabic letter at the start, followed by a dot, a slash or
 *   a space, is an abbreviation, whatever it abbreviates;
 * - a referrer that is not a person — «مستشفى …», «معمل …», «عيادة …», «مركز …»,
 *   «خارجي», «Hospital …» — which laboratories do type in this field;
 * - text that does not start with a letter (a phone number typed in its place).
 *
 * A name in Arabic letters takes {@link DOCTOR_TITLE_AR}; one in Latin letters
 * takes {@link DOCTOR_TITLE_EN}, the same title in English.
 */
export const DOCTOR_TITLE_AR = 'ا.د';
export const DOCTOR_TITLE_EN = 'Prof. Dr.';

/** What may follow a title word: the end, a space, or the punctuation typed after one. */
const AFTER = String.raw`(?=$|[\s.\/\\:_\-،,()])`;

/** One Arabic letter, then a dot, slash or space: «د/», «د.», «ا.د», «ا د», «ا.م.د». */
const ARABIC_ABBREVIATION = /^\p{Script=Arabic}(?:\s*[.\/\\:_\-]|\s+(?=\S))/u;

/** On the FOLDED text (see `fold`): alef forms as «ا», no harakat or tatweel, ة as ه. */
const ARABIC_TITLE = new RegExp(
  String.raw`^(?:ال)?(?:دكتور|دكتوراه|استاذ|بروفيسور|بروفسور|بروف|استشاري|اخصائي)ه?` + AFTER,
);
const ARABIC_NOT_A_PERSON = new RegExp(
  String.raw`^(?:ال)?(?:مستشفي|مستشفيات|عياده|عيادات|مركز|معمل|مختبر|مجمع|مستوصف|مؤسسه|موسسه|شركه|صيدليه|جمعيه|هيئه|وحده|قسم|خارجي|ذاتي|بدون|لا يوجد|غير)` +
    AFTER,
);

const LATIN_TITLE = new RegExp(String.raw`^(?:dr|doctor|prof|professor|assoc|assist|asst)` + AFTER, 'i');
const LATIN_NOT_A_PERSON = new RegExp(
  String.raw`^(?:the\s+)?(?:hospital|clinic|clinics|polyclinic|center|centre|lab|labs|laboratory|medical|pharmacy|company|self|op|o\.p|none|unknown|outpatient)` +
    AFTER,
  'i',
);

/** Alike for the checks: «أ/إ/آ» as «ا», «ى» as «ي», «ة» as «ه», no harakat or tatweel. */
function fold(text: string): string {
  return text
    .replace(/[ً-ْٰـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
}

/** Whether the name needs nothing in front: titled already, not a person, or not a name. */
export function hasDoctorTitle(name: string | null | undefined): boolean {
  const text = (name ?? '').trim();
  if (!text || !/^\p{L}/u.test(text)) return true;
  if (ARABIC_ABBREVIATION.test(text)) return true;
  const folded = fold(text);
  return (
    ARABIC_TITLE.test(folded) ||
    ARABIC_NOT_A_PERSON.test(folded) ||
    LATIN_TITLE.test(text) ||
    LATIN_NOT_A_PERSON.test(text)
  );
}

/** The name as shown: trimmed, with «ا.د» (or «Prof. Dr.») in front when it has no title. Empty stays empty. */
export function doctorTitle(name: string | null | undefined): string {
  const text = (name ?? '').trim();
  if (hasDoctorTitle(text)) return text;
  return `${/\p{Script=Arabic}/u.test(text) ? DOCTOR_TITLE_AR : DOCTOR_TITLE_EN} ${text}`;
}
