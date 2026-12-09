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
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { groupBySection } from '@lab-shared/catalogue';
import { InputType, ObjectId, RESULT_FLAG_ICON, ResultFlag } from '@lab-shared/models';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiValidationError } from '@space/core-http';
import { LangService, LocalizedPipe, localize } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import {
  Alert,
  Btn,
  Combobox,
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

import { CultureEntry } from './culture/culture-entry';
import {
  CultureDraft,
  MicrobiologyLists,
  cultureDraft,
  culturePayload,
  draftFromLog,
  cultureProblem,
} from './culture/culture.models';
import { downscaleImage } from './downscale-image';
import { formatRange } from './format-range';
import { ReportHistogramView } from '@lab-shared/reports';
import { RESULT_ENTRY_BACKEND } from './result-entry-backend';
import {
  PreviousResult,
  ResultEntryItem,
  ResultImageRow,
  ResultSheet,
  SavedResult,
  SheetColumn,
  StoredReading,
  enteringInstrument,
} from './result-entry.models';
import {
  CustomEntry,
  customPayload,
  customProblem,
  effectiveInterval,
  effectiveUnit,
  EntryProblem,
  entryControl,
  entryProblem,
  evaluateCalculated,
  formulaPatientValues,
  FormulaResult,
  numericOf,
  previewFlag,
  storedCustom,
} from './result-sheet';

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

/** What the form is opened with: `dialog.open(ResultEntryModal, { data: { item } })`. */
export interface ResultEntryData {
  item: ResultEntryItem;
}

/** A reading's interval in words — see `ResultEntryModal.rangeNote`. */
interface RangeNote {
  /** "12 – 15 g/dL", or the range as the laboratory prints it. */
  range: string;
  /** The reference profile it was chosen from ("Adult female"); '' when none, or custom. */
  whose: string;
  /** Typed for this result alone. */
  custom: boolean;
  /** Intervals exist, but none covers this patient. */
  none: boolean;
}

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
 * rules (`result-sheet/`) — on save the server recomputes every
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
 * Two switches, off by default: *custom unit* and *custom reference range* —
 * for a sample sent out, or read on another method, when the catalogue is right
 * for everything else. On, they show their boxes, started from what the
 * catalogue says; what is typed is sent with that one reading and changes
 * nothing in the test (`result-sheet/custom.ts`).
 *
 * They sit under the field of an analysis that measures ONE value — a hormone,
 * a sugar, a serology — together with its normal range written out, since a
 * sheet of one field has the room the tooltip saves on a blood count. A sheet
 * of many fields does without them: two switches under each of twenty fields
 * was a second form on top of the first, for the rare result that needs one.
 * There they appear only where the stored reading already carries a custom unit
 * or range, so an amendment shows it and can still turn it off.
 *
 * ## Shared by the lab app and the portal
 *
 * What stands behind the form is a `ResultEntryBackend` (`RESULT_ENTRY_BACKEND`):
 * the lab app's API for a real visit item, or the portal's sample patient. The
 * form offers only what the backend has — the earlier results, pictures, the
 * print button — and is otherwise the same form in both.
 */
@Component({
  selector: 'lab-result-entry-modal',
  templateUrl: './result-entry-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    ModalShell,
    SaControl,
    Combobox,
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
    CultureEntry,
    ReportHistogramView,
  ],
  host: { '(keydown)': 'saveOnEnter($event)' },
})
export class ResultEntryModal {
  private readonly backend = inject(RESULT_ENTRY_BACKEND);
  private readonly dialogRef = inject(DialogRef<boolean>);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly langService = inject(LangService);

  protected readonly item = inject<ResultEntryData>(DIALOG_DATA).item;

  /**
   * Nothing behind the form can store a result — the portal's sample patient,
   * trying an analysis while the catalogue is improved. Everything previews as it
   * would at a laboratory; there is no Save, and the form says so.
   */
  protected readonly trial = !this.backend.enter;

  /**
   * The patient's earlier results for this analysis, shown under each field so
   * a reading can be compared with the last ones while it is typed. Fetched
   * the first time they are asked for; null until then. Offered only where the
   * backend has a patient with a history.
   */
  protected readonly offersPrevious = !!this.backend.previous;
  protected readonly previous = signal<PreviousResult[] | null>(null);
  protected readonly showPrevious = signal(false);
  protected readonly loadingPrevious = signal(false);

  protected togglePrevious(): void {
    const fetchPrevious = this.backend.previous?.bind(this.backend);
    if (!fetchPrevious) return;
    const on = !this.showPrevious();
    this.showPrevious.set(on);
    if (!on || this.previous() || this.loadingPrevious()) return;
    this.loadingPrevious.set(true);
    fetchPrevious(this.item._id)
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

  /** Whether "print with the earlier results" is offered: the backend has it, and this user may. */
  protected readonly canPrintWithPrevious = computed(() => !!this.backend.printWithPrevious?.allowed());

  /** Open the visit's report with the earlier results printed under each analysis. */
  protected printWithPrevious(): void {
    const print = this.backend.printWithPrevious;
    if (!print) return;
    this.dialogRef.close(false);
    print.open(this.item);
  }

  protected readonly sheet = signal<ResultSheet | null>(null);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly notes = signal<string>('');

  /** The test's ready-made comments, offered under the note box. */
  protected readonly presetComments = computed(() =>
    (this.sheet()?.presetComments ?? []).map((text) => text.trim()).filter(Boolean),
  );

  /**
   * Add a ready-made comment to the note — on a line of its own after what is
   * there, and only once: a second tap on the same phrase changes nothing.
   */
  protected addPresetComment(text: string): void {
    const current = this.notes().trimEnd();
    if (current.split('\n').some((line) => line.trim() === text)) return;
    this.notes.set(current ? `${current}\n${text}` : text);
  }

  /** What was typed, by column (link) id. Calculated columns never appear here. */
  protected readonly values = signal<Record<ObjectId, string>>({});

  /**
   * The fields a FIRST entry started at the parameter's default — "Yellow" —
   * by column id. Kept so the form can say how many it filled and still stand
   * as filled, and clear exactly those.
   */
  protected readonly defaulted = signal<Record<ObjectId, string>>({});

  /** How many fields still hold the default they started at — what the banner counts. */
  protected readonly untouchedDefaults = computed(() => {
    const typed = this.values();
    return Object.entries(this.defaulted()).filter(([id, value]) => typed[id] === value).length;
  });

  /**
   * Whether a field starts at its default: on a FIRST entry only — an
   * amendment starts from what was saved, and a reading left blank then was
   * left blank on purpose — on a field the form shows, and only when the
   * default can be saved as it stands. A stale one (its option since taken off
   * the list) would greet the technician with an error they did not make.
   */
  private startsFromDefault(column: SheetColumn): boolean {
    const value = column.defaultValue?.trim();
    return (
      !!value &&
      !this.isAmendment() &&
      column.showInEntry !== false &&
      !column.isCalculated &&
      entryProblem(column, value) === null
    );
  }

  /** Empties every field still at its default, for a sample that is nothing like normal. */
  protected clearDefaults(): void {
    const defaulted = this.defaulted();
    this.values.update((values) => {
      const next = { ...values };
      for (const [id, value] of Object.entries(defaulted)) {
        if (next[id] === value) next[id] = '';
      }
      return next;
    });
    this.defaulted.set({});
  }

  /** The custom unit and range switches, by column id — typed columns only. */
  protected readonly custom = signal<Record<ObjectId, CustomEntry>>({});

  /** Field errors the server returned, keyed by parameter CODE. */
  protected readonly rowErrors = signal<Record<string, string>>({});

  /**
   * A culture: its result is a growth and the organisms' sensitivities
   * (`app-culture-entry`), started from what was saved when amending.
   */
  protected readonly isCulture = computed(() => !!this.sheet()?.isCulture);
  protected readonly culture = signal<CultureDraft>(
    // What was saved, when amending; else a growth and its count noted on the bench.
    this.item.result?.culture ? cultureDraft(this.item.result.culture) : (draftFromLog(this.item.cultureLog) ?? cultureDraft(null)),
  );
  /** The laboratory's organisms, antibiotics and panels; null until they arrive. */
  protected readonly microLists = signal<MicrobiologyLists | null>(null);

  /** True once this item already carries a result — the save AMENDS it. */
  protected readonly isAmendment = computed(() => !!this.item.result?.items?.length);

  /**
   * The result is SIGNED. Saving reopens it — back to awaiting verification —
   * and the server takes that only with a written reason, kept on the result
   * and shown to whoever signs it again. So the form asks for one, and will
   * not save without it.
   */
  protected readonly amendsVerified = this.item.status === 'verified';
  /**
   * Whether that amendment asks for its reason — not where the laboratory
   * chose to amend without one (`asksAmendmentReason`, its visit settings).
   */
  protected readonly asksReason = computed(
    () => this.amendsVerified && (this.backend.asksAmendmentReason?.() ?? true),
  );
  protected readonly reason = signal('');
  /** The server's limit on the reason. */
  protected readonly REASON_MAX = 500;
  protected readonly reasonError = computed(() =>
    this.reason().trim().length > this.REASON_MAX
      ? this.transloco.translate('lis.results.amendVerified.tooLong', { max: this.REASON_MAX })
      : '',
  );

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

  /**
   * The analysis measures ONE value: the sheet offers a single field, and a
   * typed one. Counted on the sheet — what the technician sees — so a test
   * whose second column is kept off the form still counts as one.
   */
  protected readonly single = computed(() => {
    const shown = this.groups().flatMap((group) => group.items);
    return shown.length === 1 && !shown[0].isCalculated;
  });

  /** The columns whose stored reading came with a custom unit or range — see `showsCustom`. */
  private readonly customOnLoad = signal<ReadonlySet<ObjectId>>(new Set());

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
    // The patient too: an eGFR reads the age and the sex the intervals are for.
    evaluateCalculated(this.columns(), this.numericByCode(), formulaPatientValues(this.sheet()?.context)),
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
    if (this.trial || this.saving()) return false;
    if (this.asksReason() && (!this.reason().trim() || this.reasonError())) return false;
    const typed = this.values();
    const custom = this.custom();
    const editable = this.columns().filter((column) => !column.isCalculated);
    const anyFilled = editable.some((column) => (typed[column._id] ?? '').trim());
    const blocked = editable.some(
      (column) => entryProblem(column, typed[column._id] ?? '') || customProblem(custom[column._id]),
    );
    // A culture is its growth: a culture with no parameters of its own saves on it alone.
    if (this.isCulture() && cultureProblem(this.culture())) return false;
    return (anyFilled || this.isCulture()) && !blocked;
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

    this.backend.sheet(this.item._id).subscribe({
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
        const defaulted: Record<ObjectId, string> = {};
        for (const column of sheet.parameters ?? []) {
          if (column.isCalculated) continue;
          const earlier = stored.get(column._id);
          values[column._id] = earlier?.value ?? '';
          custom[column._id] = storedCustom(column, earlier);
          if (this.startsFromDefault(column)) {
            values[column._id] = defaulted[column._id] = column.defaultValue!.trim();
          }
        }
        this.values.set(values);
        this.defaulted.set(defaulted);
        this.custom.set(custom);
        this.customOnLoad.set(
          new Set(Object.keys(custom).filter((id) => custom[id].unitOn || custom[id].rangeOn)),
        );
        // A first entry starts from the analysis's own note; an amendment keeps
        // what was saved, including a note the technician cleared on purpose.
        this.notes.set(
          this.isAmendment() ? (this.item.result?.notes ?? '') : (sheet.reportComment ?? ''),
        );
        this.sheet.set(sheet);
        // The pictures as the server holds them now. The visit's row never
        // carried them, so a picture added and the form closed came back
        // missing — and could not be removed (2026-12-05).
        if (sheet.images && this.resultId()) {
          this.images.set(sheet.images);
          this.drawThumbnails();
        }
        // A culture is entered from the laboratory's lists; without them it can still be typed.
        if (sheet.isCulture) {
          this.backend.microbiologyLists().subscribe({
            next: (lists) => this.microLists.set(lists),
            error: () => this.microLists.set({ organisms: [], antibiotics: [], panels: [] }),
          });
        }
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
      // The patient's age or sex is a field of the patient's file, not a code.
      const names = computed.missing.map((code) =>
        code === 'AGE'
          ? this.transloco.translate('lis.results.patientAge')
          : code === 'FEMALE' || code === 'MALE'
            ? this.transloco.translate('lis.results.patientSex')
            : code,
      );
      return this.transloco.translate('lis.results.awaiting', { codes: [...new Set(names)].join('، ') });
    }
    if (computed.error === 'adults-only') return this.transloco.translate('lis.results.adultsOnly');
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

  /**
   * Whether the switches are offered under this field: on a one-value
   * analysis, and wherever the stored reading already had them on — decided
   * at load, so turning them off does not take them away mid-edit.
   */
  protected showsCustom(column: SheetColumn): boolean {
    return this.single() || this.customOnLoad().has(column._id);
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
    const control = this.controlOf(column);
    return control === 'number' || control === 'text' || control === 'combo' || control === 'select';
  }

  /**
   * The control a column is entered with — its `inputType`, except that a
   * Positive / Negative pick-list is answered with buttons (`entryControl`).
   */
  protected controlOf(column: SheetColumn): InputType {
    return entryControl(column);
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

    const note = this.rangeNote(column);
    if (note?.none) parts.push(t('noInterval'));
    else if (note?.custom) parts.push(`${t('fields.normalRange')}: ${note.range} (${t('custom.short')})`);
    else if (note) parts.push(`${t('fields.normalRange')}: ${note.range}`, ...(note.whose ? [note.whose] : []));

    return parts.join(' · ');
  }

  /**
   * What this reading is judged against, for the tooltip and for the line a
   * one-value analysis prints under its field: the range and whose it is, or
   * `none` when intervals exist but none covers this patient — said plainly
   * rather than showing somebody else's numbers. Null when there is nothing to
   * say: no interval at all, or a custom unit with no range (the field says
   * why that one is not judged).
   */
  protected rangeNote(column: SheetColumn): RangeNote | null {
    if (this.customOf(column)?.rangeOn) {
      // Typed for this result: whose it is would be the catalogue's answer, and it is not.
      const range = this.intervalLabel(column);
      return range ? { range, whose: '', custom: true, none: false } : null;
    }
    if (this.customOf(column)?.unitOn) return null;
    if (column.interval) {
      const range = this.intervalLabel(column);
      if (!range) return null;
      // Whose interval it is. "Normal" means nothing without it.
      const profile = column.interval.profileName;
      const whose = profile ? localize(profile, this.langService.lang() as 'ar' | 'en') : '';
      return { range, whose, custom: false, none: false };
    }
    return column.references.length ? { range: '', whose: '', custom: false, none: true } : null;
  }

  /** A paragraph takes the whole sheet; every other field shares its row — see `spans`. */
  protected isWide(column: SheetColumn): boolean {
    return this.controlOf(column) === 'textarea';
  }

  /**
   * How wide each field sits on a wide screen: a section's fields share the row
   * between them — one takes it whole, two take half each, three or more a
   * third — so an analysis of one or two readings does not leave most of the
   * sheet empty beside them. Counted per section, because each section heading
   * starts a row of its own. Below `xl` the grid has two columns, and one field
   * still takes both.
   *
   * The grid is six columns at `xl` so a half (3) and a third (2) are both whole
   * spans of it. The class names are written out whole for Tailwind to find.
   */
  protected readonly spans = computed(() => {
    const spans = new Map<ObjectId, string>();
    for (const group of this.groups()) {
      const cells = group.items.filter((item) => !this.isWide(item)).length;
      const shared = cells === 1 ? 'col-span-full' : cells === 2 ? 'xl:col-span-3' : 'xl:col-span-2';
      for (const item of group.items) spans.set(item._id, this.isWide(item) ? 'col-span-full' : shared);
    }
    return spans;
  });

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

  /**
   * Enter saves — the owner, 2026-12-06: «لما اكون فاتح النتيجه وكله تمام وادوس انتر يحفظ».
   *
   * Exactly what pressing Save does, so only when Save would press (`submit`
   * checks `canSave`). Left alone wherever Enter already means something: a
   * new line in a textarea — the notes, a paragraph result, the reason for an
   * amendment — from which Ctrl+Enter saves instead; a focused button or link,
   * which Enter presses; a list a field has open, whose own handler picks the
   * row and prevents the default first (`sa-select`, `sa-combobox`); and the
   * pictures section, whose caption is typed BEFORE the picture is chosen.
   */
  protected saveOnEnter(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing) return;
    if (event.shiftKey || event.altKey) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest('button, a[href], [role="button"], [data-result-images]')) return;
    if (target instanceof HTMLTextAreaElement && !event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    this.submit();
  }

  protected submit(): void {
    const enter = this.backend.enter?.bind(this.backend);
    if (!enter || !this.canSave()) return;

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

    enter(this.item._id, {
      items,
      notes: this.notes().trim() || null,
      ...(this.asksReason() ? { amendmentReason: this.reason().trim() } : {}),
      ...(this.isCulture() ? { culture: culturePayload(this.culture()) ?? undefined } : {}),
    })
      .subscribe({
        next: (result: SavedResult) => {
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

  /**
   * Whether the pictures section shows: the analysis takes pictures (a urine
   * sediment — `acceptsImages` on the test), or this result already HAS some,
   * which stay removable after the analysis stops taking new ones. A fasting
   * sugar shows none of it.
   */
  protected readonly showsImages = computed(
    () => !!this.imagesBackend && (!!this.sheet()?.acceptsImages || this.images().length > 0),
  );
  /** New pictures only where the analysis takes them — the server refuses the rest. */
  protected readonly takesImages = computed(() => !!this.imagesBackend && !!this.sheet()?.acceptsImages);
  /** Where pictures go; absent where nothing is stored (the portal's trial), and none are offered. */
  private readonly imagesBackend = this.backend.images ?? null;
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
    const images = this.imagesBackend;
    if (!id || !images) return;

    for (const image of this.images()) {
      const key = String(image._id);
      if (this.thumbnails()[key]) continue;
      images
        .bytes(id, image._id)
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
    const images = this.imagesBackend;
    if (!file || !images) return;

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

      const result = await firstValueFrom(images.add(id, blob, name, this.caption()));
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
    const images = this.imagesBackend;
    if (!images) return null;
    for (const picture of [...this.waiting()]) {
      try {
        const result = await firstValueFrom(
          images.add(resultId, picture.blob, picture.name, picture.caption),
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
    const images = this.imagesBackend;
    if (!id || !images) return;

    this.removing.set(imageId);
    this.imageError.set(null);
    images.remove(id, imageId).subscribe({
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
