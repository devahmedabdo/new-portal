import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';

/**
 * Restoring a new laboratory's history from its OLD system (`/data-restore`).
 * The contract: `apps/lab/src/modules/data-restore/FRONTEND.md` in the API.
 */
/** `undone`: it ran, and what it brought in was deleted since. */
export type RestoreJobStatus = 'ready' | 'running' | 'done' | 'failed' | 'undone';
export type RestoreStage = 'reading' | 'catalogue' | 'doctors' | 'patients' | 'visits' | 'prices';
export type TestDecision = 'match' | 'create' | 'skip';

export interface RestoreSystem {
  id: string;
  name: string;
  accept: string[];
}

/** Left out by a restore from a day: the older visits, and what only they needed. */
export interface RestoreLeftOut {
  visits: number;
  patients: number;
  doctors: number;
  tests: number;
  laterPayments: number;
  expenses: number;
}

export interface RestoreSummary {
  counts: {
    tests: number; doctors: number; patients: number; visits: number; results: number; readings: number; laterPayments: number;
    /** What the laboratory paid out, and the categories (one per name) it is filed under. */
    expenses: number; expenseCategories: number;
  };
  /** The first and last visit of what is KEPT — the whole file's when no `fromDay` is set. */
  period: { from: string; to: string } | null;
  /** The whole file's first and last visit (absent on a read from before 2026-12-02). */
  filePeriod?: { from: string; to: string } | null;
  /** What a `fromDay` leaves out; null with none. */
  leftOut?: RestoreLeftOut | null;
  money:{ charged: number; discount: number; paidAtVisits: number; paidLater: number; owed: number; paidOut: number };
  problems: { code: string; count: number }[];
  /** Old numbers this laboratory already uses for records of its own — the run is refused until they are cleared. */
  clashes: { patients: number; visits: number; invoices: number };
  /** Restored before: a run that stopped, or one done already. */
  already: { patients: number; visits: number };
  samplePatients: string[];
}

export interface FieldMatch {
  fieldKey: string;
  label: string;
  readings: number;
  action: 'match' | 'link' | 'create';
  code: string;
  name: string;
  unit: string;
}

export interface TestMatch {
  testKey: string;
  name: string;
  results: number;
  decision: TestDecision;
  basis: 'code' | 'template' | 'name' | 'chosen' | null;
  /** Matched by number while the names disagree — worth a look. */
  review: boolean;
  labTest?: { id: string; code: string; name: string };
  createCode?: string;
  fields: FieldMatch[];
}

export interface RestoreReport {
  tests: { matched: number; created: number; skipped: number };
  parameters: { created: number; added: number };
  doctors: { created: number; reused: number };
  patients: { created: number; existing: number };
  visits: { created: number; existing: number };
  results: number;
  payments: number;
  prices: number;
  /**
   * Written, already there from an earlier run, left out because their day is
   * closed; categories made or found by name. Absent on the report of a restore
   * run before expenses were restored.
   */
  expenses?: { created: number; existing: number; closedDays: number; categories: { created: number; reused: number } };
  seconds: number;
}

export interface RestoreJob {
  _id: string;
  system: string;
  fileName: string;
  status: RestoreJobStatus;
  summary: RestoreSummary;
  matches?: TestMatch[];
  applyPrices: boolean;
  /**
   * Restore from this day on (`yyyy-MM-dd`, on the laboratory's clock); null:
   * the whole file. The summary and the matches are of what it keeps.
   */
  fromDay: string | null;
  progress: { stage: RestoreStage; done: number; total: number } | null;
  report: RestoreReport | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  undoneAt: string | null;
}

/** What one old system's restores left in the laboratory (`GET /data-restore/restored`). */
export interface RestoredData {
  system: string;
  name: string;
  patients: number;
  visits: number;
  doctors: number;
  tests: number;
  parameters: number;
  expenses: number;
  since: string | null;
  /** Restored records changed since — they go with the rest. */
  changed: number;
  /** Restored visits a delete keeps: the laboratory took money on their bill since, or claimed it. */
  visitsInUse: number;
  /** Restored patients a delete keeps: the laboratory has seen them since. */
  patientsInUse: number;
}

/** What deleting restored data took away, and kept because the laboratory uses it. */
export interface UndoReport {
  deleted: {
    patients: number; visits: number; items: number; results: number; invoices: number; payments: number;
    doctors: number; tests: number; links: number; parameters: number; categories: number; prices: number;
    expenses: number; expenseCategories: number;
  };
  kept: {
    patients: number; visits: number; doctors: number; tests: number; links: number; parameters: number; categories: number;
    /** On a day closed since: the closing counted them. */
    expenses: number; expenseCategories: number;
  };
  seconds: number;
}

@Injectable({ providedIn: 'root' })
export class DataRestoreApi {
  private readonly api = inject(ApiService);
  private readonly path = 'data-restore';

  systems(): Observable<RestoreSystem[]> {
    return this.api.get<RestoreSystem[]>(`${this.path}/systems`);
  }

  jobs(): Observable<RestoreJob[]> {
    return this.api.get<RestoreJob[]>(`${this.path}/jobs`);
  }

  job(id: string): Observable<RestoreJob> {
    return this.api.get<RestoreJob>(`${this.path}/jobs/${id}`);
  }

  /** Uploads the old system's file; the server reads it and answers what it holds. */
  inspect(file: File, system: string, timeZone: string): Observable<RestoreJob> {
    const body = new FormData();
    body.append('system', system);
    body.append('timeZone', timeZone);
    body.append('file', file, file.name);
    return this.api.post<RestoreJob>(`${this.path}/jobs`, body);
  }

  setMatch(id: string, testKey: string, choice: { decision: TestDecision; labTestId?: string }): Observable<RestoreJob> {
    return this.api.patch<RestoreJob>(`${this.path}/jobs/${id}/matches/${encodeURIComponent(testKey)}`, choice);
  }

  /** A new `fromDay` has the server read the kept file again: seconds, for a large one. */
  setOptions(id: string, options: { applyPrices?: boolean; fromDay?: string | null }): Observable<RestoreJob> {
    return this.api.patch<RestoreJob>(`${this.path}/jobs/${id}`, options);
  }

  run(id: string): Observable<RestoreJob> {
    return this.api.post<RestoreJob>(`${this.path}/jobs/${id}/run`, {});
  }

  /** Off the list, with the copy of the old database the server kept. What a run of it brought in stays. */
  deleteJob(id: string): Observable<unknown> {
    return this.api.delete<unknown>(`${this.path}/jobs/${id}`);
  }

  restored(): Observable<RestoredData[]> {
    return this.api.get<RestoredData[]>(`${this.path}/restored`);
  }

  /** Deletes what restores from that system brought in from its file. */
  deleteRestored(system: string): Observable<UndoReport> {
    return this.api.delete<UndoReport>(`${this.path}/restored/${encodeURIComponent(system)}`);
  }
}
