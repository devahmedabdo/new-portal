import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';

/**
 * Restoring a new laboratory's history from its OLD system (`/data-restore`).
 * The contract: `apps/lab/src/modules/data-restore/FRONTEND.md` in the API.
 */
export type RestoreJobStatus = 'ready' | 'running' | 'done' | 'failed';
export type RestoreStage = 'reading' | 'catalogue' | 'doctors' | 'patients' | 'visits' | 'prices';
export type TestDecision = 'match' | 'create' | 'skip';

export interface RestoreSystem {
  id: string;
  name: string;
  accept: string[];
}

export interface RestoreSummary {
  counts: { tests: number; doctors: number; patients: number; visits: number; results: number; readings: number; laterPayments: number };
  period: { from: string; to: string } | null;
  money: { charged: number; discount: number; paidAtVisits: number; paidLater: number; owed: number };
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
  progress: { stage: RestoreStage; done: number; total: number } | null;
  report: RestoreReport | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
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

  setOptions(id: string, options: { applyPrices: boolean }): Observable<RestoreJob> {
    return this.api.patch<RestoreJob>(`${this.path}/jobs/${id}`, options);
  }

  run(id: string): Observable<RestoreJob> {
    return this.api.post<RestoreJob>(`${this.path}/jobs/${id}/run`, {});
  }
}
