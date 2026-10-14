import { AbstractControl, ValidationErrors } from '@angular/forms';

import {
  COUNTRY_CODE_PATTERN,
  RESULT_MESSAGE_MAX_LENGTH,
  WhatsappSettings,
  WhatsappSettingsPayload,
} from '../data-access/whatsapp.models';

/**
 * Pure helpers behind the WhatsApp settings page, its pairing panel and its
 * test dialog. Kept apart so a spec can pin them without rendering anything.
 */

/**
 * `٠١٠…` → `010…`. Lab staff type on Arabic keyboards, and both the server's
 * `\d` and the gateway's number parser know ASCII digits only — an Arabic-Indic
 * number would be refused as "not a valid phone", or its digits silently
 * dropped. Covers Arabic-Indic (U+0660–0669) and Extended/Persian (U+06F0–06F9).
 */
export function asciiDigits(value: string | null | undefined): string {
  return (value ?? '').replace(/[٠-٩۰-۹]/g, (digit) =>
    String((digit.charCodeAt(0) & 0xf) % 10),
  );
}

/**
 * A phone as the API should receive it: ASCII digits, trimmed. Separators and a
 * leading `+` are left alone — the gateway reads `+20 100 123 4567` and
 * `01001234567` alike, and a client that rewrote them would be inventing a rule
 * the server does not have.
 */
export function normalizePhone(value: string | null | undefined): string {
  return asciiDigits(value).trim();
}

/** `+201001234567` for a digits-only phone as the gateway reports one; '' for none. */
export function displayPhone(digits: string | null | undefined): string {
  const clean = asciiDigits(digits).replace(/\D+/g, '');
  return clean ? `+${clean}` : '';
}

/**
 * First-strong isolate … pop: keeps a phone number, a code or a date in one
 * piece inside a translated sentence. A toast is plain text, so `<bdi>` is not
 * available there, and `+201001234567` inside Arabic otherwise renders as
 * `201001234567+`.
 */
export function isolate(value: string): string {
  // U+2068 FIRST STRONG ISOLATE … U+2069 POP DIRECTIONAL ISOLATE, written as
  // escapes: the characters themselves are invisible in an editor.
  return `⁨${value}⁩`;
}

/** `2:05` — what is left of a pairing code's life. Never negative. */
export function countdownLabel(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

/**
 * The 422 message `applyServerErrors` could not place on a field — it parks
 * those on the form group as `server` — or null. A dialog that draws no
 * form-level error shows this beside its button instead, so no 422 is silent.
 */
export function serverFormError(errors: ValidationErrors | null | undefined): string | null {
  const message = errors?.['server'];
  return typeof message === 'string' && message.trim() ? message : null;
}

// ----- validators ---------------------------------------------------------------

/**
 * `defaultCountryCode` exactly as the server's Zod schema takes it —
 * `/^\d{1,4}$/` — after Arabic digits are made ASCII (which `settingsPayload`
 * also does, so what passes here is what is sent). An empty field is left to
 * `Validators.required`.
 */
export function countryCodeValidator(control: AbstractControl): ValidationErrors | null {
  const value = asciiDigits(String(control.value ?? '')).trim();
  if (!value) return null;
  return COUNTRY_CODE_PATTERN.test(value) ? null : { pattern: true };
}

/**
 * The server TRIMS `resultMessage` and then wants 1–3000 characters, so a
 * message of spaces is empty and the limit counts the trimmed text. Mirrored
 * here rather than approximated with `Validators.required` / `maxLength`, which
 * would pass the first and refuse text the server accepts.
 */
export function resultMessageValidator(control: AbstractControl): ValidationErrors | null {
  const trimmed = String(control.value ?? '').trim();
  if (!trimmed) return { required: true };
  if (trimmed.length > RESULT_MESSAGE_MAX_LENGTH) {
    return {
      maxlength: { requiredLength: RESULT_MESSAGE_MAX_LENGTH, actualLength: trimmed.length },
    };
  }
  return null;
}

// ----- the settings form ----------------------------------------------------------

/** The form's value from the server's settings, with safe fallbacks for a missing field. */
export function settingsFormValue(settings: Partial<WhatsappSettings> | null | undefined): WhatsappSettings {
  return {
    enabled: Boolean(settings?.enabled),
    attachPdf: settings?.attachPdf ?? true,
    defaultCountryCode: String(settings?.defaultCountryCode ?? '20'),
    resultMessage: String(settings?.resultMessage ?? ''),
  };
}

/** Whether two settings objects would draw the same form. */
export function sameSettings(
  a: Partial<WhatsappSettings> | null | undefined,
  b: Partial<WhatsappSettings> | null | undefined,
): boolean {
  const left = settingsFormValue(a);
  const right = settingsFormValue(b);
  return (
    left.enabled === right.enabled &&
    left.attachPdf === right.attachPdf &&
    left.defaultCountryCode === right.defaultCountryCode &&
    left.resultMessage === right.resultMessage
  );
}

/**
 * `PATCH /whatsapp/settings` — only what differs from what the server last
 * said, normalized the way the server would store it.
 *
 * Only the changed fields, because a `defaultCountryCode` in the body makes the
 * server PATCH the gateway too — a second round trip on every save of the
 * wording otherwise. With nothing saved to compare against, everything is sent.
 */
export function settingsPayload(
  value: Partial<WhatsappSettings>,
  saved: WhatsappSettings | null | undefined,
): WhatsappSettingsPayload {
  const next: WhatsappSettings = {
    enabled: Boolean(value.enabled),
    attachPdf: Boolean(value.attachPdf),
    defaultCountryCode: asciiDigits(String(value.defaultCountryCode ?? '')).trim(),
    resultMessage: String(value.resultMessage ?? '').trim(),
  };
  if (!saved) return next;
  const payload: WhatsappSettingsPayload = {};
  if (next.enabled !== saved.enabled) payload.enabled = next.enabled;
  if (next.attachPdf !== saved.attachPdf) payload.attachPdf = next.attachPdf;
  if (next.defaultCountryCode !== saved.defaultCountryCode) {
    payload.defaultCountryCode = next.defaultCountryCode;
  }
  if (next.resultMessage !== saved.resultMessage) payload.resultMessage = next.resultMessage;
  return payload;
}

// ----- the test dialog's number ---------------------------------------------------

/**
 * Where the test dialog remembers the last number it sent to — this browser
 * only, a convenience and nothing more. The signed-in user carries no phone
 * today (`AuthUser` has none), so this is the default the dialog can offer.
 */
export const TEST_PHONE_STORAGE_KEY = 'lis.whatsapp.testPhone';

/** The number last used for a test, or '' — storage can be missing or refuse (private mode). */
export function rememberedTestPhone(): string {
  try {
    return globalThis.localStorage?.getItem(TEST_PHONE_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function rememberTestPhone(phone: string): void {
  try {
    globalThis.localStorage?.setItem(TEST_PHONE_STORAGE_KEY, phone);
  } catch {
    // A convenience; nothing to do when storage is unavailable.
  }
}
