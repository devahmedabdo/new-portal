/**
 * The home-visit booking's pure pieces — the days offered, the digits a phone
 * keyboard types, the map's address — kept apart from the page so they are
 * tested without a browser.
 */

/** How many days ahead the page offers, as chips. The server takes up to 60. */
export const BOOKING_DAYS = 14;

export interface BookingDay {
  /** `yyyy-MM-dd`, on this phone's calendar. */
  value: string;
  weekday: string;
  day: string;
  month: string;
  /** "Today" and "tomorrow" read better than a date. */
  relative: 'today' | 'tomorrow' | null;
}

/** `yyyy-MM-dd` of a date on THIS phone's calendar — never `toISOString()`, which is UTC's day. */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The days a patient may pick, from today. Latin digits in both languages, as the rest of the app. */
export function bookingDays(today: Date, lang: string, count = BOOKING_DAYS): BookingDay[] {
  const locale = lang === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn';
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const month = new Intl.DateTimeFormat(locale, { month: 'short' });
  const days: BookingDay[] = [];
  for (let i = 0; i < count; i++) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i, 12);
    days.push({
      value: localDay(date),
      weekday: weekday.format(date),
      day: String(date.getDate()),
      month: month.format(date),
      relative: i === 0 ? 'today' : i === 1 ? 'tomorrow' : null,
    });
  }
  return days;
}

/**
 * Digits as a server reads them. An Arabic keyboard types ٠١٢٣ (and a Persian
 * one ۰۱۲۳); `\d` on the server does not match them, so a code typed that way
 * was "wrong" however right it was.
 */
export function asciiDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** A one-time code as typed: its digits only, at most six. */
export function codeDigits(value: string): string {
  return asciiDigits(value).replace(/\D/g, '').slice(0, 6);
}

/**
 * OpenStreetMap's own embeddable map around a point, with a pin on it — no
 * script and no key. Built from numbers only, so the URL can be trusted as a
 * frame's address.
 */
export function mapEmbedUrl(lat: number, lng: number, span = 0.004): string {
  const f = (n: number) => n.toFixed(6);
  const bbox = [lng - span, lat - span / 2, lng + span, lat + span / 2].map(f).join(',');
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${f(lat)},${f(lng)}`;
}

/** Directions to the point in Google Maps — what whoever drives there opens. */
export function mapsLink(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/** Whether this page may ask for the location at all: only over HTTPS (or localhost), and where the browser can. */
export function canLocate(win: (Window & typeof globalThis) | null | undefined): boolean {
  return !!win && win.isSecureContext === true && !!win.navigator?.geolocation;
}

/**
 * A photo from the phone, made small enough to send: its longer side at most
 * `maxSide` pixels, as a JPEG data URL. A camera's 8 MB picture becomes about
 * 150 kB and a doctor's handwriting stays readable (the owner, 2026-11-28: the
 * photos are kept on the platform's own disk, and in its nightly backup).
 */
export async function shrinkPhoto(file: File, maxSide = 1280, quality = 0.72): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Not a picture'));
      img.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas');
    // A PNG with transparency would turn black as a JPEG: paper is white.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}
