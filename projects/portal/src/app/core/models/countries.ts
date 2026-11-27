/**
 * The countries the platform sells in — mirrors the server's
 * `libs/shared/src/tenant/countries.ts` (2026-11-27). A customer belongs to one;
 * only that country's packages are offered to it, priced in its money.
 *
 * `online: false` (Qatar): the Ministry of Public Health requires health data to
 * stay in Qatar, and our servers are not there — a Qatari laboratory runs on its
 * own server, so it is RESERVED (offline), never provisioned here, and has no
 * online packages. The server refuses both; the screens never offer them.
 *
 * A record from before has no country: read it with {@link countryOf} (Egypt).
 */
export const COUNTRIES = {
  EG: { currency: 'EGP', money: { ar: 'ج.م', en: 'EGP' }, online: true, lab: { ar: 'المعمل', en: 'the lab' } },
  IQ: { currency: 'IQD', money: { ar: 'د.ع', en: 'IQD' }, online: true, lab: { ar: 'المختبر', en: 'the lab' } },
  QA: { currency: 'QAR', money: { ar: 'ر.ق', en: 'QAR' }, online: false, lab: { ar: 'المختبر', en: 'the lab' } },
  // Priced in DOLLARS: the Yemeni rial trades at two rates, Aden's about three times Sanaa's.
  YE: { currency: 'USD', money: { ar: 'دولار', en: 'USD' }, online: true, lab: { ar: 'المختبر', en: 'the lab' } },
} as const;

export type CountryCode = keyof typeof COUNTRIES;
export const COUNTRY_CODES = Object.keys(COUNTRIES) as CountryCode[];
export const DEFAULT_COUNTRY: CountryCode = 'EG';

export function countryOf(value: unknown): CountryCode {
  return typeof value === 'string' && value in COUNTRIES ? (value as CountryCode) : DEFAULT_COUNTRY;
}

/** Whether a customer of this country may be hosted on our servers. */
export const sellsOnline = (country: unknown): boolean => COUNTRIES[countryOf(country)].online;

/** A price with its thousands marked — an Iraqi package is 450,000. */
export const amount = (n: number | null | undefined): string => (n ?? 0).toLocaleString('en-US');
