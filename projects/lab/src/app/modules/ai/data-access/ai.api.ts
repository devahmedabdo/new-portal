import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';
import { AiStreamEvent, streamAnswer } from './ai-stream';

/** The providers a laboratory may connect (lab API `modules/ai`, FRONTEND.md there). */
export const AI_PROVIDERS = ['gemini', 'groq', 'openrouter', 'openai', 'anthropic', 'cloudflare'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const AI_LANGUAGES = ['ar-eg', 'ar', 'en', 'ar-en', 'auto'] as const;
export const AI_TONES = ['professional', 'friendly', 'technical', 'concise', 'detailed'] as const;
export const AI_LENGTHS = ['short', 'balanced', 'detailed'] as const;
/** Mirrors the server's `CUSTOM_INSTRUCTIONS_MAX`. */
export const CUSTOM_INSTRUCTIONS_MAX = 2000;

/** Every reason the gateway or a provider gives (`lis.ai.reasons.*`). */
export const AI_REASONS = [
  'no-connection',
  'disabled',
  'no-model',
  'key-unreadable',
  'empty-answer',
  'invalid-key',
  'rate-limited',
  'model-not-found',
  'model-unsupported',
  'not-in-free-tier',
  'bad-request',
  'provider-error',
  'timeout',
  'unreachable',
  'bad-response',
] as const;

export interface AiProviderInfo {
  id: AiProvider;
  name: string;
  dialect: 'openai' | 'anthropic';
  needsAccountId: boolean;
  keyUrl: string;
  freeTier: boolean;
}

export interface AiTestRecord {
  at: string;
  ok: boolean;
  reason?: string;
  detail?: string;
  latencyMs?: number;
  model?: string;
}

export interface AiConnection {
  _id: string;
  name: string;
  provider: AiProvider;
  /** `…abcd` — all of the key the server ever answers. */
  keyHint: string;
  accountId: string | null;
  model: string;
  enabled: boolean;
  isDefault: boolean;
  lastTest: AiTestRecord | null;
  createdAt: string | null;
}

export interface AiPreferences {
  language: (typeof AI_LANGUAGES)[number];
  tone: (typeof AI_TONES)[number];
  length: (typeof AI_LENGTHS)[number];
  bullets: boolean;
  headings: boolean;
  examples: boolean;
  customInstructions: string;
}

export interface AiSettings {
  preferences: AiPreferences;
  defaultConnection: string | null;
  /** The instructions these preferences make, as every provider gets them. */
  preview: string;
}

/**
 * A model of a key, as the server ranked it (`ai-model-rank.ts`): best first, with the three a person
 * chooses between marked — `recommended`, `strong`, `fast` — and whether the provider's free plan covers it.
 */
export interface AiModelOption {
  id: string;
  name: string;
  tier: 'recommended' | 'strong' | 'fast' | 'other';
  free: boolean;
  preview: boolean;
}

/** A saved connection, or a key being typed (blank fields of a saved one use what it holds). */
export interface AiDraft {
  connectionId?: string | null;
  provider?: AiProvider;
  apiKey?: string;
  accountId?: string | null;
  model?: string;
}

export type AiOutcome<T> = ({ ok: true } & T) | { ok: false; reason: string; detail?: string };

export interface AiAnswer {
  text: string;
  provider: AiProvider;
  model: string;
  connection: { _id: string; name: string };
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

/** A visit's results explained — `POST /reports/visits/:visitId/ai-explanation` (2026-12-03). */
export interface AiExplanation {
  text: string;
  provider: AiProvider;
  model: string;
  connection: { _id: string; name: string };
}

export interface AiUsageTotals {
  requests: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
}

export interface AiUsage {
  days: number;
  since: string;
  totals: AiUsageTotals;
  byConnection: (AiUsageTotals & { connection: string | null; connectionName: string | null; provider: AiProvider; providerName: string; model: string })[];
  byDay: (AiUsageTotals & { day: string })[];
  recent: {
    _id: string;
    at: string;
    purpose: string;
    provider: AiProvider;
    model: string;
    connectionName: string | null;
    ok: boolean;
    reason: string | null;
    inputTokens: number;
    outputTokens: number;
    latencyMs: number;
    by: { name: { ar: string; en: string } | string | null; username: string | null } | null;
  }[];
}

@Injectable({ providedIn: 'root' })
export class AiApi {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);

  /**
   * A visit's explanation written as it comes — `…/ai-explanation/stream`; a
   * server without it (404) is asked the plain way (`explainVisit`).
   */
  explainVisitStream(visitId: string): Observable<AiStreamEvent<AiExplanation>> {
    return streamAnswer<AiExplanation>(this.http, `${this.api.baseUrl}/reports/visits/${visitId}/ai-explanation/stream`, {}, () =>
      this.explainVisit(visitId),
    );
  }

  /** The Try box written as it comes — `ai/ask/stream`; the plain `ask` where the server has none. */
  askStream(prompt: string, connectionId: string | null): Observable<AiStreamEvent<AiAnswer>> {
    const body = { prompt, ...(connectionId ? { connectionId } : {}) };
    return streamAnswer<AiAnswer>(this.http, `${this.api.baseUrl}/ai/ask/stream`, body, () => this.ask(prompt, connectionId));
  }

  providers(): Observable<AiProviderInfo[]> {
    return this.api.get<AiProviderInfo[]>('ai/providers');
  }

  connections(): Observable<AiConnection[]> {
    return this.api.get<AiConnection[]>('ai/connections');
  }

  create(body: { name: string; provider: AiProvider; apiKey: string; accountId?: string | null; model?: string }): Observable<AiConnection> {
    return this.api.post<AiConnection>('ai/connections', body);
  }

  update(id: string, body: { name?: string; apiKey?: string; accountId?: string | null; model?: string; enabled?: boolean }): Observable<AiConnection> {
    return this.api.patch<AiConnection>(`ai/connections/${id}`, body);
  }

  remove(id: string): Observable<{ deleted: string }> {
    return this.api.delete<{ deleted: string }>(`ai/connections/${id}`);
  }

  models(draft: AiDraft): Observable<AiOutcome<{ models: AiModelOption[] }>> {
    return this.api.post('ai/models', draft);
  }

  test(draft: AiDraft): Observable<AiOutcome<{ latencyMs: number; model?: string }> & { latencyMs?: number }> {
    return this.api.post('ai/test', draft);
  }

  settings(): Observable<AiSettings> {
    return this.api.get<AiSettings>('ai/settings');
  }

  saveSettings(body: AiPreferences & { defaultConnection: string | null }): Observable<AiSettings> {
    return this.api.put<AiSettings>('ai/settings', body);
  }

  /**
   * A visit's results explained by the laboratory's AI — only the patient's sex
   * and age go with them. A failure is an answer (`no-results`, `no-connection`…).
   */
  explainVisit(visitId: string): Observable<AiOutcome<AiExplanation>> {
    return this.api.post(`reports/visits/${visitId}/ai-explanation`, {});
  }

  ask(prompt: string, connectionId: string | null): Observable<AiOutcome<AiAnswer>> {
    return this.api.post('ai/ask', { prompt, ...(connectionId ? { connectionId } : {}) });
  }

  usage(days: number): Observable<AiUsage> {
    return this.api.get<AiUsage>(`ai/usage?days=${days}`);
  }
}
