/**
 * "Estimate with AI": what's in a food nobody typed into the list.
 *
 * The previous version of this app had the same button, calling Gemini
 * straight from the browser — with the API key written into the source code,
 * where everyone who opened the app (or the repository) could read it and
 * spend its quota. Here the user pastes THEIR OWN key on the profile screen
 * and it lives only in this device's storage: nothing in the code, nothing in
 * the build.
 *
 * It is the one feature that needs the network. Everything else, including
 * typing the figures by hand, works offline.
 */
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { Stored } from '../local-db';
import { Macros } from '../models';

/** The model the previous version used; small, fast and cheap for a four-number answer. */
export const AI_MODEL = 'gemini-2.5-flash-lite';
export const AI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${AI_MODEL}:generateContent`;
/** Where a user gets a key. */
export const AI_KEY_URL = 'https://aistudio.google.com/apikey';

/** Why an estimate failed, as a translation key under `fit.ai`. */
export type AiErrorKey = 'noKey' | 'offline' | 'badKey' | 'quota' | 'notFood' | 'failed';

export class AiEstimateError extends Error {
  constructor(readonly key: AiErrorKey) {
    super(`AI estimate failed: ${key}`);
  }
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
}

@Injectable({ providedIn: 'root' })
export class AiNutritionService {
  private readonly http = inject(HttpClient);
  private readonly key = new Stored<string>('aiKey', '');

  readonly hasKey = computed(() => !!this.key.value().trim());

  /** The last four characters, so the screen can show WHICH key is saved without showing it. */
  readonly keyHint = computed(() => {
    const key = this.key.value().trim();
    return key ? `••••${key.slice(-4)}` : '';
  });

  saveKey(key: string): void {
    this.key.set(key.trim());
  }

  clearKey(): void {
    this.key.set('');
  }

  /**
   * Calories and macros of `amount` of `food` — "كشري" and "one medium plate",
   * or "protein bar" and "100 g". Throws `AiEstimateError` with a reason the
   * screen can translate.
   */
  async estimate(food: string, amount: string): Promise<Macros> {
    const key = this.key.value().trim();
    if (!key) throw new AiEstimateError('noKey');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new AiEstimateError('offline');

    let response: GeminiResponse;
    try {
      response = await firstValueFrom(
        this.http.post<GeminiResponse>(AI_ENDPOINT, buildRequest(food, amount), {
          headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        }),
      );
    } catch (error) {
      throw new AiEstimateError(errorKey(error));
    }

    const macros = parseEstimate(response);
    if (!macros) throw new AiEstimateError('failed');
    if (macros.calories <= 0) throw new AiEstimateError('notFood');
    return macros;
  }
}

/** The request body: a plain question, and a schema so the answer is four numbers, not prose. */
export function buildRequest(food: string, amount: string) {
  const prompt =
    'You are a nutrition expert. Estimate the nutritional content of this food, which may be ' +
    `written in Arabic or English: "${food.trim()}". Amount: ${amount.trim()}. ` +
    'Give the values for that whole amount: calories in kcal, and protein, carbohydrates and fat ' +
    'in grams. If it is not a food, return 0 for everything.';
  return {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          calories: { type: 'NUMBER' },
          protein: { type: 'NUMBER' },
          carbs: { type: 'NUMBER' },
          fat: { type: 'NUMBER' },
        },
        required: ['calories', 'protein', 'carbs', 'fat'],
      },
    },
  };
}

/**
 * The four numbers out of Gemini's answer, or null when it is not that.
 *
 * Fences are stripped even though JSON mode should not produce them — the
 * previous version met them — and every value must be a finite, non-negative
 * number, because a guess is going into somebody's day totals.
 */
export function parseEstimate(response: GeminiResponse | null | undefined): Macros | null {
  const text = response?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) return null;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text.replace(/```json|```/g, '').trim());
  } catch {
    return null;
  }
  const n = (value: unknown) => (typeof value === 'number' ? value : Number(value));
  const macros = { calories: n(data['calories']), protein: n(data['protein']), carbs: n(data['carbs']), fat: n(data['fat']) };
  const valid = Object.values(macros).every((value) => Number.isFinite(value) && value >= 0);
  if (!valid) return null;
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    calories: Math.round(macros.calories),
    protein: round(macros.protein),
    carbs: round(macros.carbs),
    fat: round(macros.fat),
  };
}

function errorKey(error: unknown): AiErrorKey {
  if (!(error instanceof HttpErrorResponse)) return 'failed';
  // 0: the request never got an answer — no network, or blocked on the way.
  if (error.status === 0) return 'offline';
  // Gemini answers a bad key with 400 "API key not valid", a revoked one with 403.
  if (error.status === 400 || error.status === 401 || error.status === 403) return 'badKey';
  if (error.status === 429) return 'quota';
  return 'failed';
}
