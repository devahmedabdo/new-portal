import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { groupBySection } from '@space/core-lab-catalogue';
import { ApiError, ApiValidationError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { LangService, localize } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Icon, Loading, SaControl, ToastService } from '@space/ui';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';

import { ObjectId } from '../../core/models/lis.models';
import { RESULT_FLAG_ICON, ResultFlag, isAbnormalFlag, isCriticalFlag } from '../../core/models/lis.enums';
import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { formatRange } from '../reference-profiles/data-access/reference-profiles.models';
import { ResultsApi } from './data-access/results.api';
import {
  PreviousResult,
  ResultItem,
  ResultReferenceRange,
  ResultRow,
  ResultSheet,
  SheetColumn,
  VerifyPayload,
  ageDaysOf,
  ageParts,
  canVerify,
  enteringInstrument,
  previousReadings,
  resultParameterId,
  resultPatient,
  resultReadings,
  resultTest,
  resultUser,
} from './data-access/results.models';

/** What the queue hands the review. */
export interface VerificationReviewData {
  resultId: ObjectId;
  /**
   * The row as the queue drew it, so the header shows at once. The review still
   * reads the result again: a value amended since the list loaded is exactly the
   * one nobody should sign without seeing.
   */
  row?: ResultRow | null;
  /** Whether "verify and next" has a next row to go to. */
  hasNext?: boolean;
}

/** How the review closed: signed or not, and whether the next row should open. */
export interface VerificationReviewOutcome {
  verified: boolean;
  next: boolean;
}

/** One reading as the review draws it — the value, and everything it is judged by. */
export interface ReviewLine {
  key: string;
  /** What the report prints for it: the short key (`RBS`) when it has one. */
  label: string;
  /** The full name, shown under the label whenever the label is the short key. */
  fullName: string | null;
  code: string | null;
  unit: string;
  /** Null when nothing was entered for it. */
  value: string | null;
  flag: ResultFlag | null;
  /** The interval the value was ACTUALLY judged against — the snapshot, never today's. */
  range: string;
  /** The critical bounds of that interval, for the tooltip. */
  rangeTitle: string;
  /** The line the laboratory configured for this answer, stored with the value. */
  note: string | null;
  calculated: boolean;
  /** The unit, or the range, was typed for this result alone — the person signing should know. */
  customUnit: boolean;
  customRange: boolean;
  /** The analyser's own flags on the reading, as it sent them — empty when typed. */
  instrumentFlags: string[];
  previous: { date: string; visitCode?: string; value: string; flag: ResultFlag }[];
}

export interface ReviewGroup {
  key: string;
  /** A section heading of the analysis; null for the readings under none. */
  title: string | null;
  lines: ReviewLine[];
}

/**
 * A value's colour by its flag: amber out of range, red for a critical.
 *
 * The same pairs the entry sheet paints its arrows with, written out one whole
 * class string at a time so Tailwind can read them in this file.
 */
const FLAG_TONE: Record<ResultFlag, string> = {
  normal: '',
  low: 'text-warning-600 dark:text-warning-400',
  high: 'text-warning-600 dark:text-warning-400',
  critical_low: 'text-error-600 dark:text-error-400',
  critical_high: 'text-error-600 dark:text-error-400',
  positive: 'text-error-600 dark:text-error-400',
  negative: '',
};

/**
 * Review one result before signing it (`/results/verification?review=<id>`).
 *
 * The queue shows WHO and WHICH analysis; this shows WHAT is being signed: each
 * reading beside its unit, the server's flag, the interval it was judged against
 * — the snapshot stored with the value, not the parameter's current one — and
 * the patient's earlier verified values of the same reading, for a delta check.
 *
 * Names, units and sections come from the entry sheet (`GET …/sheet`), because a
 * result item carries only the parameter's LINK id. The sheet is a preview of
 * today's configuration; everything that was judged — value, flag, interval — is
 * read from the result itself.
 *
 * Signing sends the report note only when the supervisor changed it: the server
 * REPLACES the result's note with whatever is sent, and ignores a blank one.
 */
@Component({
  selector: 'app-verification-review-modal',
  templateUrl: './verification-review-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    ModalShell,
    SaControl,
    Alert,
    Badge,
    Btn,
    Icon,
    Loading,
    HasPermDirective,
    DatePipe,
    StatusBadge,
  ],
})
export class VerificationReviewModal {
  private readonly api = inject(ResultsApi);
  private readonly dialogRef = inject(DialogRef<VerificationReviewOutcome>);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly langService = inject(LangService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly data = inject<VerificationReviewData>(DIALOG_DATA);
  protected readonly PERM = PERM;

  /** The result being reviewed — the queue's row at first, then the fresh read. */
  protected readonly result = signal<ResultRow | null>(this.data.row ?? null);
  protected readonly sheet = signal<ResultSheet | null>(null);
  protected readonly previous = signal<PreviousResult[] | null>(null);
  /** Earlier values are a help, not a gate: failing to load them never blocks signing. */
  protected readonly previousFailed = signal(false);

  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly verifyError = signal<string | null>(null);
  /** What the server said about the note itself, shown under the note field. */
  protected readonly noteError = signal<string | null>(null);

  /** The report note as it stands in the box — starts at the saved one. */
  protected readonly note = signal('');
  /** The note the result carries on the server. */
  protected readonly savedNote = signal('');

  protected readonly patient = computed(() => resultPatient(this.result()));
  protected readonly test = computed(() => resultTest(this.result()));
  protected readonly enteredBy = computed(() => resultUser(this.result()?.performedBy));
  /** The analyser that sent the values — set instead of a person on an analyser's result. */
  protected readonly enteredByInstrument = computed(() => enteringInstrument(this.result()?.entrySource));
  protected readonly verifiedBy = computed(() => resultUser(this.result()?.verifiedBy));
  protected readonly readings = computed(() => resultReadings(this.result()?.items));
  protected readonly verifiable = computed(() => canVerify(this.result()));

  /** "Female · 29 years" from the patient record — who this result belongs to. */
  protected readonly patientLine = computed(() => {
    const patient = this.patient();
    if (!patient) return '';
    const parts: string[] = [];
    if (patient.gender) parts.push(this.transloco.translate(`lis.gender.${patient.gender}`));
    const age = ageParts(ageDaysOf(patient.dateOfBirth));
    if (age) parts.push(this.transloco.translate(`lis.results.context.${age.unit}`, { n: age.n }));
    return parts.join(' · ');
  });

  /**
   * Who the SHEET's intervals were resolved for — "Female · 29 years · pregnant,
   * trimester 2". Shown because "normal" means nothing without "for whom".
   */
  protected readonly contextLabel = computed(() => {
    const context = this.sheet()?.context;
    if (!context) return '';
    const t = (key: string, params?: Record<string, unknown>) =>
      this.transloco.translate(`lis.results.context.${key}`, params);
    const parts: string[] = [];
    if (context.gender) parts.push(t(context.gender));
    const age = ageParts(context.ageDays);
    if (age) parts.push(t(age.unit, { n: age.n }));
    if (context.pregnant) {
      parts.push(
        context.trimester
          ? `${t('pregnant')} — ${t('trimester', { n: context.trimester })}`
          : t('pregnant'),
      );
    }
    return parts.join(' · ');
  });

  /** The readings under the analysis's section headings, in the order the report prints. */
  protected readonly groups = computed<ReviewGroup[]>(() => {
    const result = this.result();
    const sheet = this.sheet();
    if (!result || !sheet) return [];
    return reviewGroups(result, sheet, this.previous(), (value) =>
      localize(value as never, this.langService.lang() as 'ar' | 'en'),
    );
  });

  /** Readings on the sheet that were left blank — worth a look before signing. */
  protected readonly blankCount = computed(
    () => this.groups().reduce((sum, group) => sum + group.lines.filter((line) => line.value === null).length, 0),
  );

  /** A note that is not what was saved — the only case in which one is sent. */
  protected readonly noteChanged = computed(() => this.note().trim() !== this.savedNote().trim());
  /** Emptied: the server ignores a blank note, so the saved one would stay. */
  protected readonly noteCleared = computed(() => !!this.savedNote().trim() && !this.note().trim());

  constructor() {
    this.note.set(this.data.row?.notes ?? '');
    this.savedNote.set(this.data.row?.notes ?? '');

    // An object URL holds its blob until it is revoked.
    this.destroyRef.onDestroy(() => {
      if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
      for (const url of Object.values(this.thumbnails())) URL.revokeObjectURL(url);
    });

    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.previousFailed.set(false);

    const id = this.data.resultId;
    const known = this.data.row?.visitItem ?? null;
    const fresh$ = this.api.get(id);

    // Everything the review needs is keyed by the visit item, which never changes
    // for a result — so when the row is at hand the three reads go together.
    const request$: Observable<{ result: ResultRow; sheet: ResultSheet; previous: PreviousResult[] | null }> =
      known
        ? forkJoin({ result: fresh$, sheet: this.api.sheet(known), previous: this.previousOf(known) })
        : fresh$.pipe(
            switchMap((result) =>
              forkJoin({
                sheet: this.api.sheet(result.visitItem),
                previous: this.previousOf(result.visitItem),
              }).pipe(map((rest) => ({ result, ...rest }))),
            ),
          );

    request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ result, sheet, previous }) => {
        // The note box follows the fresh read unless somebody already typed in it.
        if (!this.noteChanged()) this.note.set(result.notes ?? '');
        this.savedNote.set(result.notes ?? '');
        this.result.set(result);
        this.sheet.set(sheet);
        this.previous.set(previous);
        this.loading.set(false);
        this.drawThumbnails();
      },
      error: (error: unknown) => {
        this.loadError.set(this.messageOf(error));
        this.loading.set(false);
      },
    });
  }

  private previousOf(visitItem: ObjectId): Observable<PreviousResult[] | null> {
    return this.api.previous(visitItem, 3).pipe(
      catchError(() => {
        this.previousFailed.set(true);
        return of(null);
      }),
    );
  }

  // ----- drawing a reading -----------------------------------------------------

  protected flagIcon(flag: ResultFlag | null): string {
    return flag ? RESULT_FLAG_ICON[flag] : '';
  }

  protected flagTone(flag: ResultFlag | null): string {
    return flag ? FLAG_TONE[flag] : '';
  }

  /** Only a flag worth a word gets its badge; "normal" beside every row is noise. */
  protected showsFlag(flag: ResultFlag | null): boolean {
    return isAbnormalFlag(flag);
  }

  protected isCritical(flag: ResultFlag | null): boolean {
    return isCriticalFlag(flag);
  }

  protected userName(user: { username: string; name?: unknown } | null): string {
    if (!user) return '';
    const name = user.name ? localize(user.name as never, this.langService.lang() as 'ar' | 'en') : '';
    return name || user.username;
  }

  // ----- attached pictures -----------------------------------------------------

  /** Object URLs for the thumbnails, by image id — revoked when the review closes. */
  protected readonly thumbnails = signal<Record<string, string>>({});

  private drawThumbnails(): void {
    const result = this.result();
    if (!result) return;
    for (const image of result.images ?? []) {
      const key = String(image._id);
      if (this.thumbnails()[key]) continue;
      this.api
        .imageBytes(result._id, image._id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (blob) => {
            // Not every test environment, or every old browser, has object URLs.
            if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
            this.thumbnails.update((current) => ({ ...current, [key]: URL.createObjectURL(blob) }));
          },
          // A thumbnail that will not load still leaves its caption in the list.
          error: () => undefined,
        });
    }
  }

  // ----- signing ---------------------------------------------------------------

  protected verify(next: boolean): void {
    const result = this.result();
    if (!result || !canVerify(result) || this.saving() || this.loading()) return;

    const note = this.note().trim();
    // Sent only when changed: the server replaces the report note with it.
    const payload: VerifyPayload = note && this.noteChanged() ? { notes: note } : {};

    this.saving.set(true);
    this.verifyError.set(null);
    this.noteError.set(null);
    this.api
      .verify(result._id, payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.toaster.show({
            message: this.transloco.translate('lis.results.verified'),
            icon: 'circle-check',
            type: 'success',
          });
          this.dialogRef.close({ verified: true, next: next && !!this.data.hasNext });
        },
        error: (error: unknown) => {
          this.saving.set(false);
          // A message about the note goes under the note; everything else — a
          // 400 "already verified" or "nothing entered yet" — is the server's
          // own words, beside the button that caused it.
          const raw: unknown = error instanceof ApiValidationError ? error.errors?.['notes'] : null;
          const noteMessage = raw ? (Array.isArray(raw) ? String(raw[0] ?? '') : String(raw)) || null : null;
          this.noteError.set(noteMessage);
          this.verifyError.set(noteMessage ? null : this.messageOf(error));
        },
      });
  }

  protected close(): void {
    this.dialogRef.close({ verified: false, next: false });
  }

  /**
   * The patient's visits — the closest the queue can get to THIS result's visit.
   * A result carries its visit item and no visit id, so the visit itself cannot
   * be opened from here; its patient's list can, and the visit is one click on.
   */
  protected openPatientVisits(): void {
    const patient = this.patient();
    if (!patient) return;
    this.dialogRef.close({ verified: false, next: false });
    void this.router.navigate(['/visits'], { queryParams: { 'f.patient': patient._id } });
  }

  protected openAlerts(): void {
    this.dialogRef.close({ verified: false, next: false });
    void this.router.navigate(['/critical-alerts']);
  }

  private messageOf(error: unknown): string {
    return error instanceof ApiError && error.message
      ? error.message
      : this.transloco.translate('common.error');
  }
}

// ----- the review's rows, as a pure function ------------------------------------

/**
 * The review's rows: every column of the sheet, in the report's order under its
 * section headings, each carrying the value that was entered for it — and, last,
 * any value whose column has since left the analysis, so nothing entered is
 * hidden from the person signing it.
 *
 * A column kept off the entry form (`showInEntry: false`) is listed only when it
 * holds a value: nobody could have typed one, so its blank is not an omission.
 */
export function reviewGroups(
  result: ResultRow,
  sheet: ResultSheet,
  previous: readonly PreviousResult[] | null,
  localizeName: (value: unknown) => string,
  unknownLabel = '—',
): ReviewGroup[] {
  const byParameter = new Map<string, ResultItem>();
  for (const item of result.items ?? []) byParameter.set(String(resultParameterId(item)), item);

  const columns = [...(sheet.parameters ?? [])]
    .sort((a, b) => a.order - b.order)
    .filter((column) => column.showInEntry !== false || hasValue(byParameter.get(column._id)));

  const groups: ReviewGroup[] = groupBySection(columns, sheet.sections, (column) => column.section).map(
    (group, index) => ({
      key: group.section?._id ?? `ungrouped-${index}`,
      title: group.section?.name ?? null,
      lines: group.items.map((column) =>
        lineOf(column, byParameter.get(column._id) ?? null, previous, localizeName),
      ),
    }),
  );

  // Values entered against a column the analysis no longer has.
  const known = new Set(columns.map((column) => column._id));
  const orphans = (result.items ?? []).filter(
    (item) => !known.has(String(resultParameterId(item))) && hasValue(item),
  );
  if (orphans.length) {
    groups.push({
      key: 'orphans',
      title: null,
      lines: orphans.map((item) => {
        const parameter = typeof item.parameter === 'string' ? null : item.parameter;
        const unit = item.unit?.trim() || parameter?.unit || '';
        return {
          key: String(resultParameterId(item)),
          label: parameter?.name ? localizeName(parameter.name) : unknownLabel,
          fullName: null,
          code: null,
          unit,
          value: item.value,
          flag: item.flag ?? null,
          ...rangeOf(item.referenceRange, unit),
          note: item.notes?.trim() || null,
          calculated: false,
          customUnit: !!item.unit?.trim(),
          customRange: item.referenceRange?.source === 'custom',
          instrumentFlags: item.instrumentFlags ?? [],
          previous: previousReadings(previous, String(resultParameterId(item))),
        };
      }),
    });
  }
  return groups;
}

function hasValue(item: ResultItem | null | undefined): item is ResultItem {
  return !!item && item.value !== undefined && item.value !== null && String(item.value).trim() !== '';
}

function lineOf(
  column: SheetColumn,
  item: ResultItem | null,
  previous: readonly PreviousResult[] | null,
  localizeName: (value: unknown) => string,
): ReviewLine {
  const name = localizeName(column.name) || column.code;
  const shortKey = column.reportKey?.trim() || '';
  const entered = hasValue(item);
  // A unit typed for this one result is the one its value is in.
  const unit = (entered && item.unit?.trim()) || column.unit || '';
  return {
    key: column._id,
    label: shortKey || name,
    fullName: shortKey && shortKey !== name ? name : null,
    code: column.code || null,
    unit,
    value: entered ? String(item.value) : null,
    flag: entered ? (item.flag ?? null) : null,
    ...rangeOf(entered ? item.referenceRange : null, unit),
    note: entered ? item.notes?.trim() || null : null,
    calculated: !!column.isCalculated,
    customUnit: entered && !!item.unit?.trim(),
    customRange: entered && item.referenceRange?.source === 'custom',
    instrumentFlags: entered ? (item.instrumentFlags ?? []) : [],
    previous: previousReadings(previous, column._id),
  };
}

/**
 * The snapshot the value was judged against, as the report prints it — and its
 * critical bounds for the tooltip. A qualitative interval with no wording of its
 * own reads as its expected answers.
 */
function rangeOf(
  range: ResultReferenceRange | null | undefined,
  unit: string,
): { range: string; rangeTitle: string } {
  if (!range) return { range: '', rangeTitle: '' };
  let label = formatRange(range);
  if (label && !range.displayText && unit) label = `${label} ${unit}`;
  if (!label && range.textOptions?.length) label = range.textOptions.join(' / ');

  const bounds: string[] = [];
  if (range.criticalLow != null) bounds.push(`< ${range.criticalLow}`);
  if (range.criticalHigh != null) bounds.push(`> ${range.criticalHigh}`);
  return { range: label, rangeTitle: bounds.join('  ') };
}
