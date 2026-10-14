import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Alert, Badge, Btn, Card, Kpi, SaControl, ToastService } from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { AttendanceApi } from '../data-access/hr.api';
import { ImportOutcome, ImportPunch, ImportResult } from '../data-access/hr.models';

/** The endpoint's own ceiling — 1 to 5000 punches per request. */
const MAX_PUNCHES = 5000;

interface ParsedLine {
  line: number;
  raw: string;
  punch?: ImportPunch;
  problem?: string;
}

/**
 * Punch import (`/hr/attendance/import`) — a batch in the same shape a capture
 * device produces.
 *
 * No fingerprint or RFID driver ships yet, so today this is how a night's
 * punches get in: a clerk pastes them out of whatever the terminal exported.
 * The endpoint is deliberately the SAME ONE a future driver will use, so
 * nothing about days, pairing or scoring changes when one is written.
 *
 * `employeeRef` IS A BADGE NUMBER — the employee's code or their national id,
 * never a Mongo id, because that is what terminals are programmed with.
 *
 * Two behaviours make this safe to re-run, and the screen leans on both:
 * punches are sorted by time server-side, so a batch pasted out of order still
 * pairs correctly; and a punch already ingested comes back `skipped` rather
 * than `failed`, so re-importing an overlapping window is harmless.
 */
@Component({
  selector: 'app-punch-import-page',
  templateUrl: './punch-import-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    SaControl,
    Btn,
    Badge,
    Alert,
    Card,
    Kpi,
    HasPermDirective,
  ],
})
export class PunchImportPage {
  protected readonly PERM = PERM;
  protected readonly maxPunches = MAX_PUNCHES;

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(AttendanceApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly form = this.fb.group({ text: this.fb.control('') });

  protected readonly parsed = signal<ParsedLine[] | null>(null);
  protected readonly result = signal<ImportResult | null>(null);
  protected readonly saving = signal(false);

  protected readonly valid = signal<ImportPunch[]>([]);

  /**
   * Parse the pasted text into punches, one per line:
   *
   *   BADGE, timestamp [, in|out [, deviceId]]
   *
   * Parsing happens HERE rather than being posted raw so the clerk sees what
   * will be sent before anything is written — a mistyped column would otherwise
   * come back as a wall of failed rows after the fact.
   */
  protected parse(): void {
    this.result.set(null);

    const lines = this.form.controls.text.value
      .split(/\r?\n/)
      .map((line, i) => ({ line: i + 1, raw: line.trim() }))
      .filter((entry) => entry.raw && !entry.raw.startsWith('#'));

    const parsed: ParsedLine[] = lines.map(({ line, raw }) => {
      const parts = raw.split(/[,;\t]/).map((part) => part.trim());
      const [ref, at, direction, deviceId] = parts;

      if (!ref || !at) {
        return { line, raw, problem: this.transloco.translate('factory.punchImport.needsTwo') };
      }
      if (Number.isNaN(new Date(at).getTime())) {
        return { line, raw, problem: this.transloco.translate('factory.punchImport.badTime') };
      }
      if (direction && direction !== 'in' && direction !== 'out') {
        return {
          line,
          raw,
          problem: this.transloco.translate('factory.punchImport.badDirection'),
        };
      }

      return {
        line,
        raw,
        punch: {
          employeeRef: ref,
          at,
          ...(direction ? { direction: direction as 'in' | 'out' } : {}),
          ...(deviceId ? { deviceId } : {}),
        },
      };
    });

    this.parsed.set(parsed);
    this.valid.set(parsed.flatMap((entry) => (entry.punch ? [entry.punch] : [])));
  }

  protected submit(): void {
    const punches = this.valid();
    if (!punches.length || punches.length > MAX_PUNCHES) return;

    this.saving.set(true);
    this.api
      .importPunches(punches)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.saving.set(false);
          this.result.set(res);
          this.toaster.show({
            icon: res.failed ? 'circle-error' : 'check-mark',
            message: this.transloco.translate('factory.punchImport.done', {
              checkedIn: res.checkedIn,
              checkedOut: res.checkedOut,
              skipped: res.skipped,
              failed: res.failed,
            }),
            type: res.failed ? 'warning' : 'success',
          });
        },
        error: () => this.saving.set(false),
      });
  }

  protected clear(): void {
    this.form.reset({ text: '' });
    this.parsed.set(null);
    this.valid.set([]);
    this.result.set(null);
  }

  /** Only the outcomes worth a clerk's attention — the successes are a count. */
  protected problems(res: ImportResult): ImportOutcome[] {
    return res.results.filter((row) => row.action === 'failed' || row.action === 'skipped');
  }

  /** `message` is an i18n key here, not translated text — see the day sheet. */
  protected reason(outcome: ImportOutcome): string {
    if (!outcome.message) return '';
    const translated = this.transloco.translate(outcome.message);
    return translated === outcome.message
      ? this.transloco.translate('factory.daySheet.unknownReason')
      : translated;
  }
}
