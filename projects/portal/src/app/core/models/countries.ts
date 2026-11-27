/**
 * The countries the platform sells in: every Arab country — mirrors the server's
 * `libs/shared/src/tenant/countries.ts` (2026-11-28). A customer belongs to one;
 * only that country's packages are offered to it, priced in its money.
 *
 * `online: false` (Qatar, the UAE, Saudi Arabia): health data must stay in the
 * country and our servers are not there — such a laboratory runs on its own
 * server, so it is RESERVED (offline), never provisioned here, and has no online
 * packages. The server refuses both; the screens never offer them.
 *
 * Yemen, Syria, Lebanon, Sudan and Somalia are priced in DOLLARS: no single
 * reliable rate for their own money (Yemen's rial trades at two).
 *
 * A record from before has no country: read it with {@link countryOf} (Egypt).
 */
const LAB = { ar: 'المختبر', en: 'the lab' } as const;
const sold = (currency: string, ar: string, en: string, online = true, lab: { ar: string; en: string } = LAB) => ({
  currency,
  money: { ar, en },
  online,
  lab,
});

export const COUNTRIES = {
  EG: sold('EGP', 'ج.م', 'EGP', true, { ar: 'المعمل', en: 'the lab' }),
  IQ: sold('IQD', 'د.ع', 'IQD'),
  QA: sold('QAR', 'ر.ق', 'QAR', false),
  YE: sold('USD', 'دولار', 'USD'),
  SA: sold('SAR', 'ر.س', 'SAR', false),
  AE: sold('AED', 'د.إ', 'AED', false),
  KW: sold('KWD', 'د.ك', 'KWD'),
  BH: sold('BHD', 'د.ب', 'BHD'),
  OM: sold('OMR', 'ر.ع', 'OMR'),
  JO: sold('JOD', 'د.أ', 'JOD'),
  PS: sold('ILS', 'شيكل', 'ILS'),
  LB: sold('USD', 'دولار', 'USD'),
  SY: sold('USD', 'دولار', 'USD'),
  LY: sold('LYD', 'د.ل', 'LYD'),
  TN: sold('TND', 'د.ت', 'TND'),
  DZ: sold('DZD', 'د.ج', 'DZD'),
  MA: sold('MAD', 'د.م', 'MAD'),
  SD: sold('USD', 'دولار', 'USD'),
  MR: sold('MRU', 'أوقية', 'MRU'),
  SO: sold('USD', 'دولار', 'USD'),
  DJ: sold('DJF', 'ف.ج', 'DJF'),
  KM: sold('KMF', 'ف.ق', 'KMF'),
};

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
