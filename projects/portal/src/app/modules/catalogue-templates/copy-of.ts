import { LocalizedText } from '../../core/models/admin.models';

/**
 * Naming a COPY — what the create page opens with when it is opened over an
 * existing record (`…/new?copyOf=<id>`).
 *
 * Duplicating is done in the browser rather than by an endpoint, deliberately:
 * the operator sees every field of the copy before anything is written, and
 * renames and re-codes it there. These two helpers are what stops that landing
 * on the screen as two records nobody can tell apart.
 */

/** The word each half of a name is suffixed with, in the language of THAT half. */
const COPY_SUFFIX = { ar: '(نسخة)', en: '(copy)' } as const;

/**
 * `Complete Blood Count` → `Complete Blood Count (copy)`, and the Arabic half
 * in Arabic.
 *
 * Not the active UI language: the field is `{ ar, en }`, so the Arabic half
 * takes the Arabic word whoever is looking at the screen, and an empty half
 * stays empty rather than becoming a bare `(copy)`.
 */
export function copyName(name: LocalizedText | null | undefined): LocalizedText {
  const half = (value: string | undefined, suffix: string) => {
    const text = (value ?? '').trim();
    return text ? `${text} ${suffix}` : text;
  };
  return {
    ar: half(name?.ar, COPY_SUFFIX.ar),
    en: half(name?.en, COPY_SUFFIX.en),
  };
}

/**
 * `CLASSIC` → `CLASSIC-COPY`, and a copy of a copy counts up rather than
 * growing a second `-COPY`.
 *
 * A guess, not a guarantee: a code is unique platform-wide, and the server
 * refuses a clash with `422 code: alreadyExists` on the field. What this buys
 * is that the usual case — one copy of one design — saves without the operator
 * having to invent a code first.
 */
export function copyCode(code: string | null | undefined): string {
  const base = (code ?? '').trim().toUpperCase();
  if (!base) return '';

  const numbered = base.match(/^(.*-COPY)-(\d+)$/);
  if (numbered) return `${numbered[1]}-${Number(numbered[2]) + 1}`;
  if (base.endsWith('-COPY')) return `${base}-2`;
  return `${base}-COPY`;
}
