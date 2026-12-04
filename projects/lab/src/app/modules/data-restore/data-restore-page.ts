import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { tap } from 'rxjs';
import { ApiError } from '@space/core-http';
import { ConfirmService, provideModal } from '@space/ui-modal';
import { Alert, Badge, Btn, Card, Datepicker, Kpi, Option, Select, Selection } from '@space/ui';

import { Router } from '@angular/router';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { PERM } from '../../core/permissions/perm-keys';
import { MergeKind } from '../merge/data-access/merge.models';
import { MergePanel } from '../merge/merge-panel';
import { DataRestoreApi, RestoredData, RestoreJob, RestoreSystem, TestDecision, TestMatch, UndoReport } from './data-access/data-restore.api';

const POLL_MS = 2000;

/** What the duplicates list keeps in the address — cleared when the card switches between patients and doctors. */
const MERGE_LIST_PARAMS = ['q', 'page', 'limit', 'f.gender', 'f.birth', 'f.min'];

/** The matches worth a look before running: a name that disagrees, a test to be created, one left out. */
const needsLook = (match: TestMatch) => match.review || match.decision !== 'match';

/** The systems the page can say where to find the file for (`lis.dataRestore.file.hints.*`). */
const HINTED_SYSTEMS = ['lab2k', 'reallab', 'andalus'];

/**
 * `/data-restore` — bringing a new laboratory's history over from the system it
 * used before (`/data-restore` in the API; the systems so far: lab2k, realLab, Al-Andalus).
 *
 * One screen, top to bottom: the old system and its file; what the file holds
 * (counts, money, problems, numbers this laboratory already uses); how its
 * tests match the catalogue, changed here test by test; and the run, followed
 * live, ending in its report. Earlier restores are listed beneath and can be
 * opened again — a run that stopped carries on where it stopped.
 *
 * Last, the duplicates a restore leaves (the owner, 2026-12-01: an old system
 * that opened a file per visit leaves one person in many files): the merge
 * screen itself (`MergePanel`, also at `/merge/*`), patients or doctors, for
 * whoever may merge them.
 */
@Component({
  selector: 'app-data-restore-page',
  imports: [TranslocoDirective, FormsModule, DatePipe, DecimalPipe, Alert, Badge, Btn, Card, Datepicker, Kpi, Option, Select, Selection, HasPermDirective, MergePanel],
  templateUrl: './data-restore-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [...provideModal()],
})
export class DataRestorePage {
  private readonly api = inject(DataRestoreApi);
  private readonly confirm = inject(ConfirmService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private timer: ReturnType<typeof setTimeout> | null = null;

  protected readonly PERM = PERM;

  /** The duplicates this user may merge — each kind behind its own grant. */
  private readonly permissions = inject(PermissionsService);
  protected readonly mergeKinds: MergeKind[] = (['patients', 'doctors'] as const).filter((kind) =>
    this.permissions.has(kind === 'patients' ? PERM.patientsMerge : PERM.doctorsMerge),
  );
  protected readonly mergeKind = signal<MergeKind>(this.mergeKinds[0] ?? 'patients');
  protected readonly systems = signal<RestoreSystem[]>([]);
  protected readonly system = signal<string>('');
  protected readonly file = signal<File | null>(null);
  protected readonly history = signal<RestoreJob[]>([]);
  protected readonly job = signal<RestoreJob | null>(null);
  protected readonly reading = signal(false);
  protected readonly busy = signal(false);
  /** The server is reading the file again from a newly chosen day. */
  protected readonly narrowing = signal(false);
  protected readonly error = signal<string | null>(null);
  /** What each old system's restores left in the laboratory. */
  protected readonly restored = signal<RestoredData[]>([]);
  /** What the last delete of restored data took away, and from which system. */
  protected readonly undone = signal<{ name: string; report: UndoReport } | null>(null);
  /** A restore is running somewhere: nothing is deleted meanwhile. */
  protected readonly running = computed(() => this.job()?.status === 'running' || this.history().some((entry) => entry.status === 'running'));

  /** Only the matches worth a look, or all of them. */
  protected readonly onlyLook = signal(true);
  protected readonly opened = signal<ReadonlySet<string>>(new Set());
  protected readonly editing = signal<string | null>(null);
  protected readonly picked = signal<string | null>(null);

  protected readonly accept = computed(() => this.systems().find((s) => s.id === this.system())?.accept.join(',') ?? '');
  /** Where the chosen system keeps its file; a system added since has the general words. */
  protected readonly hintKey = computed(() => (HINTED_SYSTEMS.includes(this.system()) ? `lis.dataRestore.file.hints.${this.system()}` : 'lis.dataRestore.file.hint'));
  protected readonly matches = computed(() => this.job()?.matches ?? []);
  protected readonly shown = computed(() => (this.onlyLook() ? this.matches().filter(needsLook) : this.matches()));
  protected readonly tally = computed(() => {
    const all = this.matches();
    return {
      match: all.filter((m) => m.decision === 'match').length,
      create: all.filter((m) => m.decision === 'create').length,
      skip: all.filter((m) => m.decision === 'skip').length,
      review: all.filter((m) => m.review).length,
    };
  });
  protected readonly clashes = computed(() => {
    const c = this.job()?.summary?.clashes;
    return c ? c.patients + c.visits + c.invoices : 0;
  });
  protected readonly editable = computed(() => {
    const status = this.job()?.status;
    return status === 'ready' || status === 'failed';
  });
  protected readonly canRun = computed(() => this.editable() && !this.clashes() && !this.busy());
  /** The days a restore can start from: the whole file's first to last visit. */
  protected readonly fileSpan = computed(() => {
    const summary = this.job()?.summary;
    return summary?.filePeriod ?? summary?.period ?? null;
  });
  protected readonly percent = computed(() => {
    const p = this.job()?.progress;
    return p && p.total > 0 ? Math.min(100, Math.round((p.done * 100) / p.total)) : null;
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.stopPolling());
    this.api
      .systems()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((systems) => {
        this.systems.set(systems);
        if (!this.system() && systems.length) this.system.set(systems[0].id);
      });
    this.loadHistory(true);
    this.loadRestored();
  }

  // ── the file ────────────────────────────────────────────────────────────────

  protected pick(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.file.set(input.files?.[0] ?? null);
    input.value = '';
  }

  /** Uploads the file; the server reads it — a minute for a large one — and answers what it holds. */
  protected read(): void {
    const file = this.file();
    if (!file || !this.system()) return;
    this.reading.set(true);
    this.error.set(null);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    this.api
      .inspect(file, this.system(), zone)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (job) => {
          this.reading.set(false);
          this.file.set(null);
          this.show(job);
          this.loadHistory(false);
        },
        error: (error: unknown) => {
          this.reading.set(false);
          this.error.set(this.messageOf(error));
        },
      });
  }

  // ── the matching ────────────────────────────────────────────────────────────

  protected toggle(key: string): void {
    const next = new Set(this.opened());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    this.opened.set(next);
  }

  protected edit(match: TestMatch): void {
    this.editing.set(match.testKey);
    this.picked.set(match.labTest?.id ?? null);
  }

  protected decide(match: TestMatch, decision: TestDecision): void {
    const job = this.job();
    if (!job) return;
    const labTestId = decision === 'match' ? this.picked() : null;
    if (decision === 'match' && !labTestId) return;
    this.busy.set(true);
    this.api
      .setMatch(job._id, match.testKey, { decision, ...(labTestId ? { labTestId } : {}) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.busy.set(false);
          this.editing.set(null);
          this.job.set(updated);
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.error.set(this.messageOf(error));
        },
      });
  }

  /** Where the test's readings go, counted: its own parameters, the lab's added to it, new ones. */
  protected fieldsSummary(match: TestMatch): string {
    const count = (action: string) => match.fields.filter((field) => field.action === action).length;
    return this.transloco.translate('lis.dataRestore.matching.fieldsSummary', {
      match: count('match'),
      link: count('link'),
      create: count('create'),
    });
  }

  protected setApplyPrices(value: boolean): void {
    const job = this.job();
    if (!job) return;
    this.api
      .setOptions(job._id, { applyPrices: value })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (updated) => this.job.set({ ...updated, matches: this.job()?.matches }) });
  }

  /**
   * Restore from a day on, or (cleared) the whole file. The server reads the
   * file again and answers what is kept — counts, money, clashes, matches —
   * keeping the choices made test by test.
   */
  protected setFromDay(value: string | null): void {
    const job = this.job();
    const day = value || null;
    if (!job || !this.editable() || day === (job.fromDay ?? null)) return;
    this.busy.set(true);
    this.narrowing.set(true);
    this.editing.set(null);
    this.error.set(null);
    this.api
      .setOptions(job._id, { fromDay: day })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.busy.set(false);
          this.narrowing.set(false);
          this.job.set(updated);
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.narrowing.set(false);
          this.error.set(this.messageOf(error));
        },
      });
  }

  // ── the run ─────────────────────────────────────────────────────────────────

  protected run(): void {
    const job = this.job();
    if (!job || !this.canRun()) return;
    void this.confirm
      .ask({
        titleKey: 'lis.dataRestore.run.confirmTitle',
        messageKey: 'lis.dataRestore.run.confirmMessage',
        confirmKey: 'lis.dataRestore.run.start',
        color: 'warning',
        action: () => this.api.run(job._id),
      })
      .then((ok) => {
        if (ok) this.open(job._id);
      });
  }

  // ── deleting ────────────────────────────────────────────────────────────────

  /**
   * A read taken off the list — with the copy of the old database the server
   * kept of it, which holds the old system's patients. What a run of it
   * brought in stays; that is `deleteRestored`.
   */
  protected deleteJob(entry: RestoreJob): void {
    if (entry.status === 'running') return;
    void this.confirm
      .ask({
        titleKey: 'lis.dataRestore.history.deleteTitle',
        messageKey: entry.status === 'done' ? 'lis.dataRestore.history.deleteDoneMessage' : 'lis.dataRestore.history.deleteMessage',
        confirmKey: 'lis.dataRestore.history.delete',
        color: 'error',
        action: () => this.api.deleteJob(entry._id),
      })
      .then((ok) => {
        if (!ok) return;
        if (this.job()?._id === entry._id) this.job.set(null);
        this.loadHistory(false);
      });
  }

  /**
   * Everything restores from one old system brought in from its file — so a
   * restore from the wrong file, or matched wrongly, can be made again from
   * clean. What the laboratory's own records rest on is kept.
   */
  protected deleteRestored(data: RestoredData): void {
    if (this.running()) return;
    let report: UndoReport | null = null;
    void this.confirm
      .ask({
        titleKey: 'lis.dataRestore.restored.confirmTitle',
        messageKey: 'lis.dataRestore.restored.confirmMessage',
        confirmKey: 'lis.dataRestore.restored.delete',
        color: 'error',
        action: () => this.api.deleteRestored(data.system).pipe(tap((answer) => (report = answer))),
      })
      .then((ok) => {
        if (!ok) return;
        if (report) this.undone.set({ name: data.name, report });
        this.loadRestored();
        this.loadHistory(false);
        const open = this.job();
        if (open?.system === data.system) this.open(open._id);
      });
  }

  /**
   * Patients' duplicates or doctors'. The list keeps its search, page and
   * filters in the address; one kind's (a sex, a date of birth) must not filter
   * the other's, so they go before the other list reads them.
   */
  protected showMerge(kind: MergeKind): void {
    if (kind === this.mergeKind()) return;
    void this.router.navigate([], {
      queryParams: Object.fromEntries(MERGE_LIST_PARAMS.map((key) => [key, null])),
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    this.mergeKind.set(kind);
  }

  /** An earlier restore, opened again. */
  protected open(id: string): void {
    this.error.set(null);
    this.api
      .job(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (job) => this.show(job), error: (error: unknown) => this.error.set(this.messageOf(error)) });
  }

  private show(job: RestoreJob): void {
    this.job.set(job);
    this.stopPolling();
    if (job.status === 'running') this.timer = setTimeout(() => this.open(job._id), POLL_MS);
    else if (job.status === 'done') {
      this.loadHistory(false);
      this.loadRestored();
    }
  }

  private loadRestored(): void {
    this.api
      .restored()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (all) => this.restored.set(all), error: () => this.restored.set([]) });
  }

  private loadHistory(openLatest: boolean): void {
    this.api
      .jobs()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((jobs) => {
        this.history.set(jobs);
        // Back on the page while a restore runs: follow it.
        const running = jobs.find((job) => job.status === 'running');
        if (openLatest && running) this.open(running._id);
      });
  }

  private stopPolling(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private messageOf(error: unknown): string {
    return error instanceof ApiError ? error.message : this.transloco.translate('common.error');
  }
}
