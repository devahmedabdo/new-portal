import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { PERM } from '../../core/permissions/perm-keys';

/**
 * Every module the app can hold a permission on must have an audit-trail label.
 *
 * The audit screen renders `factory.auditModule.<module>`, and `module` comes
 * from the server — it is the ERP's collection name. So a new backend module
 * ships its permission codes, its routes and its screens, and the one thing
 * nobody remembers is the label on the audit filter: the row then reads
 * `factory.auditModule.erp_journal_entries` at the user, in both languages.
 * That has now happened twice (HR, then accounting), which is once more than a
 * convention deserves.
 *
 * `PERM` is the right source to check against because it is the frontend's own
 * copy of the catalogue: every module the app knows about has codes in it, and a
 * module with codes but no label is exactly the gap. It cannot catch a backend
 * module the frontend has not adopted yet — nothing static can — but by the time
 * a screen exists, its codes are here.
 *
 * `audit_logs` itself is excluded: it is the trail, not a module in it.
 */
const EXCLUDED = new Set(['audit_logs']);

/** `erp_journal_entries:post` → `erp_journal_entries`. */
function modulesFromPerm(): string[] {
  const modules = new Set<string>();
  for (const code of Object.values(PERM)) {
    const [module] = code.split(':');
    if (module && !EXCLUDED.has(module)) modules.add(module);
  }
  return [...modules].sort();
}

/** The shipped bundle itself, so the spec checks what the app actually loads. */
function labelsOf(lang: 'ar' | 'en'): Record<string, string> {
  const bundle = (lang === 'ar' ? arBundle : enBundle) as {
    factory?: { auditModule?: Record<string, string> };
  };
  return bundle.factory?.auditModule ?? {};
}

describe('audit trail module labels', () => {
  for (const lang of ['ar', 'en'] as const) {
    it(`covers every permissioned module in ${lang}`, () => {
      const labels = labelsOf(lang);
      const missing = modulesFromPerm().filter((module) => !labels[module]);

      // Named in the failure, so the fix is copy-paste rather than a hunt.
      expect(missing, `missing factory.auditModule.* in ${lang}`).toEqual([]);
    });
  }

  it('has no label for a module nothing can be granted on', () => {
    const known = new Set(modulesFromPerm());
    const stale = Object.keys(labelsOf('en')).filter(
      (module) => !known.has(module) && !EXCLUDED.has(module),
    );

    // A label with no module behind it is a module that was renamed or dropped
    // — harmless on screen, and a reliable sign the catalogue moved.
    expect(stale, 'labels with no module behind them').toEqual([]);
  });
});
