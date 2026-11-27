import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { ToastService } from '@space/ui';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { ApiService } from '../services/api.service';
import { FEATURE, FeaturesService, InitResponse, planChanged } from './features.service';

/**
 * What the plan includes — and, as importantly, what the app does while it
 * does not know yet. `has()` is optimistic before `/init` answers and after it
 * fails: the server enforces every feature with 402 anyway, and a failed
 * bootstrap must not strip a paying lab's menu.
 */
describe('FeaturesService', () => {
  let service: FeaturesService;
  let requests: { path: string; answer: Subject<InitResponse> }[];
  let toasts: unknown[];

  beforeEach(() => {
    requests = [];
    toasts = [];
    const api = {
      get: (path: string) => {
        const answer = new Subject<InitResponse>();
        requests.push({ path, answer });
        return answer.asObservable();
      },
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: api },
        { provide: ToastService, useValue: { show: (option: unknown) => toasts.push(option) } },
        { provide: TranslocoService, useValue: { translate: (key: string) => key } },
      ],
    });
    service = TestBed.inject(FeaturesService);
  });

  function answer(init: InitResponse): void {
    const pending = requests.at(-1)!;
    pending.answer.next(init);
    pending.answer.complete();
  }

  it('says yes to everything until /init answers', () => {
    expect(service.loaded()).toBe(false);
    expect(service.has(FEATURE.whatsapp)).toBe(true);
    expect(service.has('anything.at.all')).toBe(true);
  });

  it('reads GET /init once, and then answers from the plan', () => {
    service.load();
    service.load();
    expect(requests.map((r) => r.path)).toEqual(['init']);

    answer({ features: { [FEATURE.whatsapp]: true, [FEATURE.labsCore]: true } });
    service.load();

    expect(requests).toHaveLength(1);
    expect(service.loaded()).toBe(true);
    expect(service.has(FEATURE.whatsapp)).toBe(true);
    // A MAP: a code that is absent is not in the plan.
    expect(service.has(FEATURE.sms)).toBe(false);
    expect(service.hasAll([FEATURE.whatsapp, FEATURE.labsCore])).toBe(true);
    expect(service.hasAll([FEATURE.whatsapp, FEATURE.sms])).toBe(false);
  });

  it('treats an answer with no feature map as a plan with none', () => {
    service.load();
    answer({});
    expect(service.features()).toEqual({});
    expect(service.has(FEATURE.whatsapp)).toBe(false);
  });

  it('stays optimistic when /init fails, and tries again on the next load', () => {
    service.load();
    requests[0].answer.error(new Error('offline'));

    expect(service.loaded()).toBe(false);
    expect(service.has(FEATURE.whatsapp)).toBe(true);

    service.load();
    expect(requests).toHaveLength(2);
  });

  it('forgets the plan on reset, and ignores an answer that arrives after it', () => {
    service.load();
    answer({ features: {} });
    expect(service.has(FEATURE.whatsapp)).toBe(false);

    service.reset();
    expect(service.loaded()).toBe(false);
    expect(service.has(FEATURE.whatsapp)).toBe(true);

    // The next session's request, then a reset before it answers.
    service.load();
    const late = requests.at(-1)!;
    service.reset();
    late.answer.next({ features: {} });
    expect(service.loaded()).toBe(false);
    expect(service.has(FEATURE.whatsapp)).toBe(true);
  });

  it('refresh: asks again, keeps the old answer until the new one, and says so when the plan moved', () => {
    service.load();
    answer({ features: { [FEATURE.labsCore]: true }, subscription: { plan: { code: 'BASIC', name: { ar: '', en: '' } }, status: 'active', daysRemaining: 10, isReadOnly: false } });
    expect(service.has(FEATURE.whatsapp)).toBe(false);

    service.refresh();
    service.refresh(); // one at a time
    expect(requests).toHaveLength(2);
    expect(service.has(FEATURE.whatsapp)).toBe(false); // still the old answer

    answer({ features: { [FEATURE.labsCore]: true, [FEATURE.whatsapp]: true }, subscription: { plan: { code: 'PRO', name: { ar: '', en: '' } }, status: 'active', daysRemaining: 30, isReadOnly: false } });
    expect(service.has(FEATURE.whatsapp)).toBe(true);
    expect(toasts).toHaveLength(1);
  });

  it('refresh: says nothing when the plan is the same — only a counter moved', () => {
    service.load();
    answer({ features: { [FEATURE.labsCore]: true }, counters: { pendingResults: 1 } });
    service.refresh();
    answer({ features: { [FEATURE.labsCore]: true }, counters: { pendingResults: 4 } });
    expect(toasts).toEqual([]);
  });

  it('refresh: does nothing before the first load, and drops an answer that lands after a sign-out', () => {
    service.refresh();
    expect(requests).toEqual([]);

    service.load();
    answer({ features: {} });
    service.refresh();
    const late = requests.at(-1)!;
    service.reset();
    late.answer.next({ features: { [FEATURE.whatsapp]: true } });
    expect(service.loaded()).toBe(false);
    expect(toasts).toEqual([]);
  });

  it('a plan moves on its features, its status or read-only — not on counters', () => {
    const base: InitResponse = { features: { a: true }, subscription: { plan: null, status: 'active', daysRemaining: 1, isReadOnly: false } };
    expect(planChanged(base, { ...base, counters: { x: 9 } })).toBe(false);
    expect(planChanged(base, { ...base, features: { a: true, b: true } })).toBe(true);
    expect(planChanged(base, { ...base, subscription: { ...base.subscription!, status: 'suspended' } })).toBe(true);
    expect(planChanged(base, { ...base, subscription: { ...base.subscription!, isReadOnly: true } })).toBe(true);
  });

  it('keeps the WhatsApp code the server gates on', () => {
    expect(FEATURE.whatsapp).toBe('integrations.whatsapp');
  });
});
