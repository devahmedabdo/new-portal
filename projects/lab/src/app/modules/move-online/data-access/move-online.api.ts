import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';

/**
 * Moving an offline laboratory online (`/offline-migration`, offline profile
 * only — see `apps/lab/src/offline/migration` on the server).
 */
export type MoveStage = 'connected' | 'checked' | 'backed-up' | 'rehearsed' | 'moving' | 'moved' | 'verified' | 'completed';
export type MoveStep = 'connect' | 'check' | 'backup' | 'rehearse' | 'move' | 'verify' | 'switch';

export interface MoveProblem {
  code: string;
  message: string;
  collection?: string;
}

export interface MoveStatus {
  stage: MoveStage | null;
  frozen?: boolean;
  running: { step: MoveStep; startedAt: string; progress?: { label: string; done: number; total: number } } | null;
  error: { step: MoveStep; message: string; at: string } | null;
  destination?: { api: string; app: string; migrationId: string; expiresAt: string; laboratory: { id: string; code: string } } | null;
  check?: {
    at: string;
    collections: { name: string; rows: number; moves: number; reason?: string }[];
    documents: number;
    files: { count: number; bytes: number };
    blockers: MoveProblem[];
    warnings: MoveProblem[];
  };
  backup?: { file: string; createdAt: string; collections: number; documents: number; files: number; checked: boolean };
  rehearsal?: { at: string; documents: number; files: number };
  move?: { done: string[]; sent: Record<string, number>; files: number; startedAt: string; finishedAt?: string };
  verification?: { at: string; ok: boolean; rounds: number; differ: string[]; collections: number; files: number };
  completedAt?: string;
  movedTo?: string;
  history: { at: string; step: MoveStep | 'cancel'; ok: boolean; note?: string }[];
}

/** The steps in order, and the stage each one leaves the move at. */
export const STEPS: { step: MoveStep; after: MoveStage }[] = [
  { step: 'connect', after: 'connected' },
  { step: 'check', after: 'checked' },
  { step: 'backup', after: 'backed-up' },
  { step: 'rehearse', after: 'rehearsed' },
  { step: 'move', after: 'moved' },
  { step: 'verify', after: 'verified' },
  { step: 'switch', after: 'completed' },
];

const ORDER: MoveStage[] = ['connected', 'checked', 'backed-up', 'rehearsed', 'moving', 'moved', 'verified', 'completed'];

/** How far the move has come: -1 before connecting. */
export const reached = (stage: MoveStage | null) => (stage ? ORDER.indexOf(stage) : -1);

@Injectable({ providedIn: 'root' })
export class MoveOnlineApi {
  private readonly api = inject(ApiService);

  status(): Observable<MoveStatus> {
    return this.api.get<MoveStatus>('offline-migration');
  }

  connect(key: string): Observable<MoveStatus> {
    return this.api.post<MoveStatus>('offline-migration/connect', { key });
  }

  /** Starts a step; it runs on, and `status()` follows it. */
  run(step: Exclude<MoveStep, 'connect'>, body: { passphrase?: string; code?: string } = {}): Observable<MoveStatus> {
    return this.api.post<MoveStatus>(`offline-migration/${step}`, body);
  }

  cancel(): Observable<MoveStatus> {
    return this.api.post<MoveStatus>('offline-migration/cancel', {});
  }
}
