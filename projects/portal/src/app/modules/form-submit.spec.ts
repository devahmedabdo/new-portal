import { describe, expect, it } from 'vitest';

/**
 * Every `<form>` that listens to `(ngSubmit)` binds `[formGroup]`.
 *
 * ## The bug this exists for
 *
 * `(ngSubmit)` is an output of `FormGroupDirective` (and of FormsModule's `NgForm`,
 * which no screen here uses). With only ReactiveFormsModule imported, a `<form>`
 * that binds no `[formGroup]` has NO directive on it: `(ngSubmit)` is a listener
 * for an event nothing emits, and the submit button makes the BROWSER submit the
 * form — the page reloads, and nothing was sent. It compiles, renders, and errors
 * nowhere.
 *
 * It shipped four times: the portal's WhatsApp test message and pairing code, the
 * WhatsApp conversations' Send button (2026-12-06), and the desktop setup's
 * activation retry — where the reload also lost the recovery sheet that is shown
 * only once. The patient sign-in had it before them (2026-11-28).
 *
 * ## Why a file scan
 *
 * The failure is the ABSENCE of a binding, and a smoke test that calls the
 * handler directly passes either way — that is exactly how these four passed.
 * The scan covers every app in the workspace, external and inline templates.
 */

const FILES = (import.meta as any).glob(['../../../../**/*.html', '../../../../**/*.ts', '!**/*.spec.ts', '!**/node_modules/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('forms submit through Angular, never the browser', () => {
  it('every <form (ngSubmit)> binds [formGroup]', () => {
    const offenders: string[] = [];
    for (const [path, text] of Object.entries(FILES)) {
      for (const tag of text.match(/<form\b[^>]*>/gs) ?? []) {
        if (/\(ngSubmit\)/.test(tag) && !/\[formGroup\]|formGroupName|ngForm|ngNoForm/.test(tag)) {
          offenders.push(`${path.replace(/\\/g, '/')}: ${tag.replace(/\s+/g, ' ')}`);
        }
      }
    }
    expect(
      offenders,
      'These forms reload the page instead of firing (ngSubmit): bind a FormGroup ' +
        '(`[formGroup]="…"`, a group around the field\'s FormControl is enough):\n' +
        offenders.join('\n'),
    ).toEqual([]);
  });

  it('finds the files it claims to scan, so a passing run means something', () => {
    expect(Object.keys(FILES).length).toBeGreaterThan(300);
    // External templates and an inline one, from two apps — read, not empty. (Vite names
    // this app's own files from here, `./…`, and the others' from `projects/`.)
    for (const path of [
      './whatsapp/settings/whatsapp-settings-page.html',
      '../../../../lab/src/app/modules/setup/setup-done.html',
      '../../../../lab/src/app/modules/whatsapp/settings/whatsapp-test-modal.ts',
    ]) {
      expect(FILES[path], path).toContain('(ngSubmit)');
    }
  });
});
