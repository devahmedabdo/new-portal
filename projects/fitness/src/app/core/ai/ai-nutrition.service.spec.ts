import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { AI_ENDPOINT, AiEstimateError, AiNutritionService, parseEstimate } from './ai-nutrition.service';

/**
 * The AI estimate goes into somebody's day totals, so the tests are about
 * what gets IN: only four sane numbers, and a clear reason when there are not.
 */

function setUp() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
  });
  return { ai: TestBed.inject(AiNutritionService), http: TestBed.inject(HttpTestingController) };
}

const answer = (text: string) => ({ candidates: [{ content: { parts: [{ text }] } }] });

/** Resolves the pending request once it is on the wire. */
async function reply(http: HttpTestingController, body: object, status = 200) {
  await Promise.resolve();
  const request = http.expectOne(AI_ENDPOINT);
  if (status === 200) request.flush(body);
  else request.flush(body, { status, statusText: 'Error' });
  return request;
}

async function reason(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return error instanceof AiEstimateError ? error.key : 'other';
  }
}

beforeEach(() => localStorage.clear());

describe('the key', () => {
  it('stays on the device, and only its end is ever shown', () => {
    setUp().ai.saveKey('  AIzaSyEXAMPLE1234  ');
    const reopened = setUp().ai;
    expect(reopened.hasKey()).toBe(true);
    expect(reopened.keyHint()).toBe('••••1234');
    reopened.clearKey();
    expect(setUp().ai.hasKey()).toBe(false);
  });

  it('refuses to ask without one, and sends nothing', async () => {
    const { ai, http } = setUp();
    expect(await reason(ai.estimate('koshary', 'one plate'))).toBe('noKey');
    http.expectNone(AI_ENDPOINT);
  });
});

describe('asking for an estimate', () => {
  it('sends the food with the key, and returns rounded figures', async () => {
    const { ai, http } = setUp();
    ai.saveKey('KEY-1234');
    const result = ai.estimate('طبق كشري', 'one medium plate');
    const request = await reply(http, answer('{"calories": 612.4, "protein": 18.26, "carbs": 110.04, "fat": 9.95}'));

    expect(await result).toEqual({ calories: 612, protein: 18.3, carbs: 110, fat: 10 });
    expect(request.request.headers.get('x-goog-api-key')).toBe('KEY-1234');
    const body = request.request.body as { contents: { parts: { text: string }[] }[]; generationConfig: { responseMimeType: string } };
    expect(body.contents[0].parts[0].text).toContain('طبق كشري');
    expect(body.contents[0].parts[0].text).toContain('one medium plate');
    // JSON mode with a schema: four numbers, not prose to be scraped.
    expect(body.generationConfig.responseMimeType).toBe('application/json');
  });

  it('reads "not a food" off an all-zero answer', async () => {
    const { ai, http } = setUp();
    ai.saveKey('KEY');
    const result = reason(ai.estimate('a chair', 'one'));
    await reply(http, answer('{"calories": 0, "protein": 0, "carbs": 0, "fat": 0}'));
    expect(await result).toBe('notFood');
  });

  it('says why Google refused', async () => {
    for (const [status, expected] of [
      [400, 'badKey'],
      [403, 'badKey'],
      [429, 'quota'],
      [500, 'failed'],
    ] as const) {
      const { ai, http } = setUp();
      ai.saveKey('KEY');
      const result = reason(ai.estimate('rice', '100 grams'));
      await reply(http, { error: {} }, status);
      expect(await result, String(status)).toBe(expected);
    }
  });

  it('reads a request that never got an answer as offline', async () => {
    const { ai, http } = setUp();
    ai.saveKey('KEY');
    const result = reason(ai.estimate('rice', '100 grams'));
    await Promise.resolve();
    http.expectOne(AI_ENDPOINT).error(new ProgressEvent('error'), { status: 0 });
    expect(await result).toBe('offline');
  });
});

describe('reading the answer', () => {
  it('tolerates code fences around the JSON', () => {
    expect(parseEstimate(answer('```json\n{"calories":100,"protein":5,"carbs":10,"fat":2}\n```'))).toEqual({
      calories: 100,
      protein: 5,
      carbs: 10,
      fat: 2,
    });
  });

  it('rejects anything that is not four non-negative numbers', () => {
    expect(parseEstimate(answer('{"calories": 100, "protein": -3, "carbs": 1, "fat": 1}'))).toBeNull();
    expect(parseEstimate(answer('{"calories": "lots", "protein": 1, "carbs": 1, "fat": 1}'))).toBeNull();
    expect(parseEstimate(answer('{"calories": 100}'))).toBeNull();
    expect(parseEstimate(answer('about 300 calories'))).toBeNull();
    expect(parseEstimate({})).toBeNull();
  });
});
