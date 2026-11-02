import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { groupBySection } from '@space/core-lab-catalogue';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiValidationError } from '@space/core-http';
import { LangService, LocalizedPipe, localize } from '@space/core-translate';
import { HasPermDirective } from '@space/core-permissions';
import { ModalShell } from '@space/ui-modal';
import {
  Alert,
  Btn,
  Icon,
  Loading,
  Option,
  SaControl,
  Select,
  Selection,
  StatusChanger,
  Statuses,
  ToastService,
} from '@space/ui';

import { ObjectId } from '../../core/models/lis.models';
import { PERM } from '../../core/permissions/perm-keys';
import { ResultFlag, RESULT_FLAG_ICON } from '../../core/models/lis.enums';
import { formatRange } from '../reference-profiles/data-access/reference-profiles.models';
import { VisitItem } from '../visits/data-access/visits.models';
import {
  CustomEntry,
  customPayload,
  customProblem,
  effectiveInterval,
  effectiveUnit,
  EntryProblem,
  entryProblem,
  evaluateCalculated,
  FormulaResult,
  numericOf,
  previewFlag,
  storedCustom,
} from './data-access/result-sheet';
import { ResultsApi } from './data-access/results.api';
import { downscaleImage } from './data-access/downscale-image';
import {
  PreviousResult,
  ResultImageRow,
  ResultRow,
  ResultSheet,
  SheetColumn,
  enteringInstrument,
} from './data-access/results.models';

/**
 * What the arrow beside a reading is painted with.
 *
 * Written out one whole class string at a time rather than assembled from the
 * flag: Tailwind emits the utilities it can READ in a file, and a name built
 * as `'text-' + colour + '-600'` appears nowhere. The pairs match the flag
 * colours the badge already uses — amber for out of range, red for a critical.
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

interface ResultModalData {
  item: VisitItem;
}

/** One reading of the result this item already carries. */
type StoredReading = NonNullable<NonNullable<VisitItem['result']>['items']>[number];

/**
 * A picture picked before the result exists: already downscaled, waiting for
 * the save that will give it something to hang off. `url` is an object URL for
 * its thumbnail, revoked with the rest when the modal closes.
 */
interface PendingImage {
  key: string;
  blob: Blob;
  name: string;
  caption: string;
  url: string;
}

/**
 * Enter or amend the results for one visit item.
 *
 * ## What the form is, and what it is not
 *
 * Each row renders the control its parameter asks for — a number, a line of
 * text, a paragraph, a pick-list, a radio group, a yes/no — from the parameter's
 * domain-level `inputType`. The server never names a component; this template
 * is the only place that maps `select` to `<sa-select>`.
 *
 * Beside each value is a READING: what the value will flag as against the
 * interval the server resolved for this patient. Calculated rows fill in as
 * their sources are typed. Both are previews, computed by mirrors of the server
 * rules (`data-access/result-sheet.ts`) — on save the server recomputes every
 * derived value, re-resolves every interval and flags everything itself, and a
 * value posted for a calculated parameter is refused outright. So calculated
 * rows are displayed, never sent.
 *
 * Rows sit under the test's section headings, in the order the report prints
 * them — a urine analysis is entered examination by examination, as it is read.
 *
 * Re-posting for an item that already has a result AMENDS it and clears any
 * prior verification; amending an already-verified item is rejected with 400.
 *
 * ## A unit or a range for this result alone
 *
 * Under every typed field, two switches, off by default: *custom unit* and
 * *custom reference range* — for a sample sent out, or read on another method,
 * when the catalogue is right for everything else. On, they show their boxes,
 * started from what the catalogue says; what is typed is sent with that one
 * reading and changes nothing in the test (`data-access/result-sheet/custom.ts`).
 * An amendment starts with them on where the stored reading had them.
 */
@Component({
  selector: 'app-result-entry-modal',
  templateUrl: './result-entry-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    ModalShell,
    SaControl,
    Select,
    Option,
    Selection,
    StatusChanger,
    Icon,
    Btn,
    Alert,
    Loading,
    LocalizedPipe,
    DatePipe,
    HasPermDirective,
  ],
})
export class ResultEntryModal {
  private readonly resultsApi = inject(ResultsApi);
  private readonly dialogRef = inject(DialogRef<boolean>);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly langService = inject(LangService);

  protected readonly item = inject<ResultModalData>(DIALOG_DATA).item;
  private readonly router = inject(Router);
  protected readonly PERM = PERM;

  /**
   * The patient's earlier results for this analysis, shown under each field so
   * a reading can be compared with the last ones while it is typed. Fetched
   * the first time they are asked for; null until then.
   */
  protected readonly previous = signal<PreviousResult[] | null>(null);
  protected readonly showPrevious = signal(false);
  protected readonly loadingPrevious = signal(false);

  protected togglePrevious(): void {
    const on = !this.showPrevious();
    this.showPrevious.set(on);
    if (!on || this.previous() || this.loadingPrevious()) return;
    this.loadingPrevious.set(true);
    this.resultsApi
      .previous(this.item._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.previous.set(rows);
          this.loadingPrevious.set(false);
        },
        error: () => {
          this.showPrevious.set(false);
          this.loadingPrevious.set(false);
        },
      });
  }

  /** The earlier readings of one field, newest first — only visits that entered it. */
  protected previousOf(column: SheetColumn): { date: string; value: string; flag: ResultFlag }[] {
    return (this.previous() ?? []).flatMap((earlier) => {
      const reading = earlier.values[column._id];
      return reading ? [{ date: earlier.date, ...reading }] : [];
    });
  }

  /** Open the visit's report with the earlier results printed under each analysis. */
  protected printWithPrevious(): void {
    this.dialogRef.close(false);
    void this.router.navigate(['/reports/visits', this.item.visit], { queryParams: { previous: 1 } });
  }

  protected readonly sheet = signal<ResultSheet | null>(null);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly notes = signal<string>('');

  /** What was typed, by column (link) id. Calculated columns never appear here. */
  protected readonly values = signal<Record<ObjectId, string>>({});

  /** The custom unit and range switches, by column id — typed columns only. */
  protected readonly custom = signal<Record<ObjectId, CustomEntry>>({});

  /** Field errors the server returned, keyed by parameter CODE. */
  protected readonly rowErrors = signal<Record<string, string>>({});

  /** True once this item already carries a result — the save AMENDS it. */
  protected readonly isAmendment = computed(() => !!this.item.result?.items?.length);

  /** The analyser that sent the stored values — null when a person typed them. */
  protected readonly fromAnalyser = enteringInstrument(this.item.result?.entrySource);

  /** The analyser's own flags on each stored reading, by parameter id. */
  private readonly analyserFlags = new Map<string, string>(
    (this.item.result?.items ?? [])
      .filter((entry) => entry.instrumentFlags?.length)
      .map((entry): [string, string] => [String(entry.parameter), entry.instrumentFlags!.join(' ')]),
  );

  protected analyserFlagsOf(column: SheetColumn): string {
    return this.analyserFlags.get(column._id) ?? '';
  }

  /**
   * What a reading is labelled on the sheet: the short name the REPORT prints
   * — `RBS` for Random Blood Glucose — when the parameter has one, and its name
   * otherwise. The technician types against what the doctor will read, and a
   * sheet of twenty full names is a sheet nobody scans.
   */
  protected columnLabel(column: SheetColumn): string {
    return column.reportKey?.trim() || this.columnName(column);
  }

  private columnName(column: SheetColumn): string {
    return localize(column.name as never, this.langService.lang() as 'ar' | 'en');
  }

  protected readonly columns = computed<SheetColumn[]>(() =>
    [...(this.sheet()?.parameters ?? [])].sort((a, b) => a.order - b.order),
  );

  /**
   * The rows under their section headings — ungrouped first, then each section
   * in its order — the same grouping the report prints.
   */
  // Only the columns the analysis offers at entry. `columns` keeps them all, so
  // a formula reading a column kept off the form still sees it.
  protected readonly groups = computed(() =>
    groupBySection(
      this.columns().filter((column) => column.showInEntry !== false),
      this.sheet()?.sections,
      (column) => column.section,
    ),
  );

  /** Every typed numeric reading, by code — what the formulas read. */
  private readonly numericByCode = computed(() => {
    const typed = this.values();
    const byCode: Record<string, number | undefined> = {};
    for (const column of this.columns()) {
      if (column.isCalculated) continue;
      byCode[column.code.toUpperCase()] = numericOf(column, typed[column._id] ?? '');
    }
    return byCode;
  });

  /** The derived columns, recomputed on every keystroke of a source. */
  protected readonly calculated = computed<Map<string, FormulaResult>>(() =>
    evaluateCalculated(this.columns(), this.numericByCode()),
  );

  /** "Female · 29 years · pregnant, trimester 2" — who the intervals are for. */
  protected readonly contextLabel = computed(() => {
    const context = this.sheet()?.context;
    if (!context) return '';
    const t = (key: string, params?: Record<string, unknown>) =>
      this.transloco.translate(`lis.results.context.${key}`, params);

    const parts: string[] = [];
    if (context.gender) parts.push(t(context.gender));
    const days = context.ageDays;
    if (typeof days === 'number') {
      if (days >= 365) parts.push(t('years', { n: Math.floor(days / 365.2425) }));
      else if (days >= 31) parts.push(t('months', { n: Math.floor(days / 30.44) }));
      else parts.push(t('days', { n: days }));
    }
    if (context.pregnant) {
      parts.push(
        context.trimester
          ? `${t('pregnant')} — ${t('trimester', { n: context.trimester })}`
          : t('pregnant'),
      );
    }
    return parts.join(' · ');
  });

  protected readonly canSave = computed(() => {
    if (this.saving()) return false;
    const typed = this.values();
    const custom = this.custom();
    const editable = this.columns().filter((column) => !column.isCalculated);
    const anyFilled = editable.some((column) => (typed[column._id] ?? '').trim());
    const blocked = editable.some(
      (column) => entryProblem(column, typed[column._id] ?? '') || customProblem(custom[column._id]),
    );
    return anyFilled && !blocked;
  });

  constructor() {
    /*
     * Pictures hang off a result, so they are only offered once one exists —
     * which is the case whenever this modal is opened to AMEND. On a first
     * entry the section says to save the numbers first, rather than the form
     * refusing to save without a camera.
     */
    const existing = this.item.result;
    if (existing?._id) {
      this.resultId.set(existing._id);
      this.images.set((existing.images ?? []) as ResultImageRow[]);
      this.drawThumbnails();
    }

    // An object URL holds its blob until it is revoked, and a technician on a
    // urine bench opens this modal all day.
    this.destroyRef.onDestroy(() => {
      for (const url of Object.values(this.thumbnails())) URL.revokeObjectURL(url);
      // Including a picture that was picked and then never saved.
      for (const picture of this.waiting()) URL.revokeObjectURL(picture.url);
    });

    this.resultsApi.sheet(this.item._id).subscribe({
      next: (sheet) => {
        // An amendment starts from what was entered last time — its custom
        // unit and range included.
        const stored = new Map<ObjectId, StoredReading>();
        for (const entry of this.item.result?.items ?? []) {
          // An id or a populated row, depending on how the visit was read.
          const ref = entry.parameter as unknown as { _id?: ObjectId } | ObjectId;
          stored.set(String(typeof ref === 'object' && ref ? ref._id : ref), entry);
        }
        const values: Record<ObjectId, string> = {};
        const custom: Record<ObjectId, CustomEntry> = {};
        for (const column of sheet.parameters ?? []) {
          if (column.isCalculated) continue;
          const earlier = stored.get(column._id);
          values[column._id] = earlier?.value ?? '';
          custom[column._id] = storedCustom(column, earlier);
        }
        this.values.set(values);
        this.custom.set(custom);
        // A first entry starts from the analysis's own note; an amendment keeps
        // what was saved, including a note the technician cleared on purpose.
        this.notes.set(
          this.isAmendment() ? (this.item.result?.notes ?? '') : (sheet.reportComment ?? ''),
        );
        this.sheet.set(sheet);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.serverError.set(
          error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
        );
        this.loading.set(false);
      },
    });
  }

  // ----- reading the row ------------------------------------------------------

  protected valueOf(column: SheetColumn): string {
    if (!column.isCalculated) return this.values()[column._id] ?? '';
    const computed = this.calculated().get(column.code);
    return computed?.value !== undefined ? String(computed.value) : '';
  }

  /** Why a calculated row is still blank, in words the technologist can act on. */
  protected calculatedNote(column: SheetColumn): string {
    const computed = this.calculated().get(column.code);
    if (!computed || computed.value !== undefined) return '';
    if (computed.error === 'missing' && computed.missing?.length) {
      return this.transloco.translate('lis.results.awaiting', {
        codes: computed.missing.join('، '),
      });
    }
    return this.transloco.translate('lis.results.cannotCalculate');
  }

  protected reading(column: SheetColumn): ResultFlag | null {
    return previewFlag(column, this.valueOf(column), effectiveInterval(column, this.customOf(column)));
  }

  // ----- a unit or a range for this result alone ------------------------------

  /** The switches under a typed field; undefined for a calculated one. */
  protected customOf(column: SheetColumn): CustomEntry | undefined {
    return this.custom()[column._id];
  }

  protected setCustom(column: SheetColumn, patch: Partial<CustomEntry>): void {
    const current = this.custom()[column._id];
    if (!current) return;
    const value = (key: keyof CustomEntry, given: unknown) =>
      key === 'unitOn' || key === 'rangeOn' ? !!given : given === null || given === undefined ? '' : String(given);
    const next = { ...current };
    for (const [key, given] of Object.entries(patch) as [keyof CustomEntry, unknown][]) {
      (next as Record<string, unknown>)[key] = value(key, given);
    }
    this.custom.update((all) => ({ ...all, [column._id]: next }));
  }

  /** The unit the reading is in: the one typed for this result, or the parameter's. */
  protected unitOf(column: SheetColumn): string {
    return effectiveUnit(column, this.customOf(column));
  }

  /** Bounds are offered for a numeric reading; any reading can carry the range in words. */
  protected takesBounds(column: SheetColumn): boolean {
    return column.valueType === 'numeric' || column.valueType === 'ratio';
  }

  protected customMessage(column: SheetColumn): string {
    const problem = customProblem(this.customOf(column));
    return problem ? this.transloco.translate(`lis.results.custom.problem.${problem}`) : '';
  }

  protected problem(column: SheetColumn): EntryProblem | null {
    return entryProblem(column, this.values()[column._id] ?? '');
  }

  /** The server's message for this row wins over the local check. */
  protected rowMessage(column: SheetColumn): string {
    const server = this.rowErrors()[column.code];
    if (server) return server;
    const problem = this.problem(column);
    // A blank required row is not an error until someone tries to save it.
    if (!problem || problem === 'required') return '';
    return this.transloco.translate(`lis.results.problem.${problem}`, {
      min: column.entryMin,
      max: column.entryMax,
    });
  }

  protected intervalLabel(column: SheetColumn): string {
    const interval = effectiveInterval(column, this.customOf(column));
    if (!interval) return '';
    const label = formatRange(interval);
    if (!label) return '';
    const unit = this.unitOf(column);
    return interval.displayText || !unit ? label : `${label} ${unit}`;
  }

  // ----- how a field is drawn -------------------------------------------------

  /**
   * Whether the control this parameter asks for can carry the arrow itself.
   *
   * `<sa-control>` has a slot at the end of the field — `[control-extra]` —
   * and a number or a line of text is exactly where an out-of-range mark
   * belongs: on the value, not in a column beside it. The others (a pick-list,
   * a pair of buttons, a paragraph) have no such slot, so their reading is
   * shown as a badge under the field instead.
   */
  protected carriesArrow(column: SheetColumn): boolean {
    if (column.isCalculated) return true;
    return (
      column.inputType === 'number' ||
      column.inputType === 'text' ||
      column.inputType === 'select'
    );
  }

  /** The arrow this reading earns — up for high, down for low, none in range. */
  protected flagIcon(column: SheetColumn): string {
    const flag = this.reading(column);
    return flag ? RESULT_FLAG_ICON[flag] : '';
  }

  /** An earlier reading's colour, by the flag it was given then. */
  protected toneOf(flag: ResultFlag): string {
    return FLAG_TONE[flag] ?? '';
  }

  /** What that arrow is painted with: amber out of range, red for a critical. */
  protected flagTone(column: SheetColumn): string {
    const flag = this.reading(column);
    return flag ? FLAG_TONE[flag] : '';
  }

  /**
   * Everything about the parameter that is not its value: the code it is known
   * by, and the interval this patient's reading will be judged against.
   *
   * Behind the label's tooltip rather than printed under the field. A sheet is
   * twenty of these at once, and a line of small grey type under every one of
   * them is twenty lines nobody reads — while the one fact a technologist
   * actually looks up, "what is normal here", is one hover away and never in
   * the way of the next value.
   */
  protected fieldTooltip(column: SheetColumn): string {
    const t = (key: string) => this.transloco.translate(`lis.results.${key}`);
    // The full name first whenever the label is the short one (RBS), so the
    // abbreviation never leaves anybody guessing which analyte it is.
    const parts: string[] = column.reportKey?.trim() ? [this.columnName(column), column.code] : [column.code];

    if (this.customOf(column)?.rangeOn) {
      // Typed for this result: whose it is would be the catalogue's answer, and it is not.
      const range = this.intervalLabel(column);
      if (range) parts.push(`${t('fields.normalRange')}: ${range} (${t('custom.short')})`);
    } else if (column.interval) {
      const range = this.intervalLabel(column);
      if (range) parts.push(`${t('fields.normalRange')}: ${range}`);
      // Whose interval it is. "Normal" means nothing without it.
      const profile = column.interval.profileName;
      if (profile) parts.push(localize(profile, this.langService.lang() as 'ar' | 'en'));
    } else if (column.references.length) {
      // Intervals exist, but none is for this patient. Said plainly, rather
      // than showing somebody else's numbers.
      parts.push(t('noInterval'));
    }

    return parts.join(' · ');
  }

  /** A paragraph takes the whole sheet; every other field is one cell wide. */
  protected isWide(column: SheetColumn): boolean {
    return column.inputType === 'textarea';
  }

  /** Yes and no as a pair of buttons, which is how the bench reads them. */
  protected readonly booleanStatuses = computed<Statuses[]>(() => [
    { id: 'yes', name: this.transloco.translate('lis.results.yes'), class: 'success' },
    { id: 'no', name: this.transloco.translate('lis.results.no'), class: 'error' },
  ]);

  /**
   * A parameter's own options as buttons.
   *
   * Built once per parameter and kept. The array is an INPUT: a fresh one on
   * every change-detection pass would write the input again on every pass, and
   * this app is zoneless — the buttons would repaint for nothing, forever.
   */
  private readonly optionButtons = new Map<string, Statuses[]>();
  protected optionStatuses(column: SheetColumn): Statuses[] {
    const cached = this.optionButtons.get(column._id);
    if (cached) return cached;
    const built: Statuses[] = (column.options ?? []).map((option) => ({
      id: option,
      name: option,
      class: 'primary' as const,
    }));
    this.optionButtons.set(column._id, built);
    return built;
  }

  // ----- writing --------------------------------------------------------------

  protected setValue(column: SheetColumn, value: unknown): void {
    if (column.isCalculated) return;
    const text = value === null || value === undefined ? '' : String(value);
    this.values.update((values) => ({ ...values, [column._id]: text }));
    if (this.rowErrors()[column.code]) {
      this.rowErrors.update(({ [column.code]: _dropped, ...rest }) => rest);
    }
  }

  protected close(): void {
    this.dialogRef.close(false);
  }

  protected submit(): void {
    if (!this.canSave()) return;

    const typed = this.values();
    // Calculated rows are never sent: the server computes them, and refuses a
    // posted value for one. A custom unit or range goes with its reading only.
    const items = this.columns()
      .filter((column) => !column.isCalculated)
      .map((column) => ({
        parameterId: column._id,
        value: (typed[column._id] ?? '').trim(),
        ...customPayload(this.customOf(column)),
      }))
      .filter((entry) => entry.value.length > 0);

    this.saving.set(true);
    this.serverError.set(null);
    this.rowErrors.set({});

    this.resultsApi
      .enter(this.item._id, { items, notes: this.notes().trim() || null })
      .subscribe({
        next: (result: ResultRow) => {
          // Criticals raise an alert server-side; say so, because someone now
          // has to acknowledge it before the workflow can move on.
          const critical = result.items?.some(
            (entry) => entry.flag === 'critical_low' || entry.flag === 'critical_high',
          );
          const done = () => {
            this.toaster.show({
              message: this.transloco.translate(
                critical ? 'lis.results.savedCritical' : 'lis.results.saved',
              ),
              icon: critical ? 'circle-warning' : 'circle-check',
              type: critical ? 'warning' : 'success',
            });
            this.dialogRef.close(true);
          };

          // The pictures picked before there was a result go up now, against
          // the result this save just made.
          if (!this.waiting().length) {
            done();
            return;
          }
          this.resultId.set(result._id);
          this.sendWaiting(result._id).then((problem) => {
            this.saving.set(false);
            if (!problem) {
              done();
              return;
            }
            // Saved, but a picture did not go up: the modal stays open on a
            // result that now exists, so pressing again sends what is left.
            this.imageError.set(problem);
          });
        },
        error: (error: unknown) => {
          this.saving.set(false);
          // The server keys entry errors by parameter code, so each lands on
          // its own row instead of one banner over a sheet of twenty columns.
          if (error instanceof ApiValidationError) {
            const byCode: Record<string, string> = {};
            for (const [code, messages] of Object.entries(error.errors ?? {})) {
              byCode[code] = Array.isArray(messages) ? messages[0] : String(messages);
            }
            this.rowErrors.set(byCode);
          }
          this.serverError.set(
            error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
          );
        },
      });
  }
  // ─── Pictures attached to the result ────────────────────────────────────────

  /**
   * The result these pictures hang off, or null while the numbers have never
   * been saved. A picture belongs to a result on the server, and there is
   * nothing to attach one to until one exists.
   *
   * Which is the server's problem and not the technician's: a picture picked
   * before there is a result WAITS here, and the save that creates the result
   * sends it. Nobody has to save the numbers, reopen the item and come back
   * with the camera.
   */
  protected readonly resultId = signal<ObjectId | null>(null);
  protected readonly images = signal<ResultImageRow[]>([]);
  protected readonly waiting = signal<PendingImage[]>([]);
  protected readonly caption = signal('');
  protected readonly uploading = signal(false);
  protected readonly removing = signal<ObjectId | null>(null);
  protected readonly imageError = signal<string | null>(null);

  /**
   * Object URLs for the thumbnails, by image id.
   *
   * The endpoint is behind the token, so the bytes are fetched and wrapped
   * rather than linked. Each URL is revoked when the modal closes: an object
   * URL holds its blob in memory until it is, and a technician working a
   * urine bench opens this modal all day.
   */
  private readonly thumbnails = signal<Record<string, string>>({});

  protected imageUrl(imageId: ObjectId): string {
    return this.thumbnails()[String(imageId)] ?? '';
  }

  /** Fetches whatever is attached and not yet drawn. */
  private drawThumbnails(): void {
    const id = this.resultId();
    if (!id) return;

    for (const image of this.images()) {
      const key = String(image._id);
      if (this.thumbnails()[key]) continue;
      this.resultsApi
        .imageBytes(id, image._id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (blob) =>
            this.thumbnails.update((current) => ({
              ...current,
              [key]: URL.createObjectURL(blob),
            })),
          // A thumbnail that will not load is not worth an error banner over:
          // the row still names the picture and can still remove it.
          error: () => undefined,
        });
    }
  }

  protected async pickImage(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // Cleared straight away, so picking the SAME file twice still fires.
    input.value = '';
    if (!file) return;

    this.uploading.set(true);
    this.imageError.set(null);
    try {
      // Scaled here rather than on the server: the bytes were never sent.
      const { blob, name } = await downscaleImage(file);
      const id = this.resultId();

      // Nothing to attach it to yet — it waits for the save, which sends it.
      if (!id) {
        this.waiting.update((queue) => [
          ...queue,
          { key: `${Date.now()}-${queue.length}`, blob, name, caption: this.caption(), url: URL.createObjectURL(blob) },
        ]);
        this.caption.set('');
        return;
      }

      const result = await firstValueFrom(this.resultsApi.addImage(id, blob, name, this.caption()));
      this.images.set(result.images ?? []);
      this.drawThumbnails();
      this.caption.set('');
    } catch (error: unknown) {
      this.imageError.set(
        error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
      );
    } finally {
      this.uploading.set(false);
    }
  }

  /** A waiting picture dropped before it was ever sent. */
  protected removeWaiting(key: string): void {
    const picture = this.waiting().find((candidate) => candidate.key === key);
    if (picture) URL.revokeObjectURL(picture.url);
    this.waiting.update((queue) => queue.filter((candidate) => candidate.key !== key));
  }

  /**
   * The waiting pictures, sent one after another now that the result exists.
   * Returns the error to show, or null when every one of them went up.
   *
   * One at a time and in order: they are the same bench, and the order they
   * were taken in is the order they print in.
   */
  private async sendWaiting(resultId: ObjectId): Promise<string | null> {
    for (const picture of [...this.waiting()]) {
      try {
        const result = await firstValueFrom(
          this.resultsApi.addImage(resultId, picture.blob, picture.name, picture.caption),
        );
        this.images.set(result.images ?? []);
        this.removeWaiting(picture.key);
      } catch (error: unknown) {
        // The numbers are saved and the result now exists, so what is left in
        // the queue can be sent again from the open modal.
        return error instanceof ApiError ? error.message : this.transloco.translate('common.error');
      }
    }
    return null;
  }

  protected removeImage(imageId: ObjectId): void {
    const id = this.resultId();
    if (!id) return;

    this.removing.set(imageId);
    this.imageError.set(null);
    this.resultsApi.removeImage(id, imageId).subscribe({
      next: (result) => {
        this.images.set(result.images ?? []);
        this.removing.set(null);
      },
      error: (error: unknown) => {
        this.removing.set(null);
        this.imageError.set(
          error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
        );
      },
    });
  }
}
