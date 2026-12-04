import { provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { Observable, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { PERM } from '../../core/permissions/perm-keys';
import { AiConnections } from './ai-connections';
import { AiPage } from './ai-page';
import { AiPreferencesTab } from './ai-preferences';
import { AiTry } from './ai-try';
import { AiUsageTab } from './ai-usage';
import { AiState } from './ai.state';
import { AI_LANGUAGES, AI_LENGTHS, AI_REASONS, AI_TONES, AiApi, AiConnection, AiModelOption, AiProviderInfo, AiSettings, AiUsage } from './data-access/ai.api';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const PROVIDERS: AiProviderInfo[] = [
  { id: 'gemini', name: 'Google Gemini', dialect: 'openai', needsAccountId: false, keyUrl: 'https://aistudio.google.com/apikey', freeTier: true },
  { id: 'groq', name: 'Groq', dialect: 'openai', needsAccountId: false, keyUrl: 'https://console.groq.com/keys', freeTier: true },
  { id: 'cloudflare', name: 'Cloudflare Workers AI', dialect: 'openai', needsAccountId: true, keyUrl: 'https://dash.cloudflare.com/profile/api-tokens', freeTier: true },
];

const CONNECTION: AiConnection = {
  _id: '6a3a23fb5248934a9c821ef1',
  name: 'Groq',
  provider: 'groq',
  keyHint: '…abcd',
  accountId: null,
  model: 'llama-x',
  enabled: true,
  isDefault: true,
  lastTest: { at: '2026-12-02T09:00:00Z', ok: false, reason: 'invalid-key', detail: 'Invalid API Key' },
  createdAt: '2026-12-01T09:00:00Z',
};

const SETTINGS: AiSettings = {
  preferences: { language: 'ar-eg', tone: 'professional', length: 'balanced', bullets: true, headings: false, examples: false, customInstructions: '' },
  defaultConnection: null,
  preview: 'You are the AI assistant inside Space Lab…',
};

const USAGE: AiUsage = {
  days: 30,
  since: '2026-11-02T00:00:00Z',
  totals: { requests: 3, failed: 1, inputTokens: 120, outputTokens: 60 },
  byConnection: [{ connection: CONNECTION._id, connectionName: 'Groq', provider: 'groq', providerName: 'Groq', model: 'llama-x', requests: 3, failed: 1, inputTokens: 120, outputTokens: 60 }],
  byDay: [
    { day: '2026-12-01', requests: 1, failed: 0, inputTokens: 40, outputTokens: 20 },
    { day: '2026-12-02', requests: 2, failed: 1, inputTokens: 80, outputTokens: 40 },
  ],
  recent: [
    { _id: 'u1', at: '2026-12-02T09:00:00Z', purpose: 'try', provider: 'groq', model: 'llama-x', connectionName: 'Groq', ok: true, reason: null, inputTokens: 40, outputTokens: 20, latencyMs: 800, by: { name: { ar: 'المدير', en: 'Manager' }, username: 'owner' } },
  ],
};

/** A key's models as the server ranks them: best first, three marked, which are free. */
const MODELS: AiModelOption[] = [
  { id: 'llama-x', name: 'Llama X', tier: 'recommended', free: true, preview: false },
  { id: 'mixtral-y', name: 'Mixtral Y', tier: 'strong', free: false, preview: false },
  { id: 'llama-x-instant', name: 'Llama X Instant', tier: 'fast', free: true, preview: false },
  { id: 'qwen-z', name: 'Qwen Z', tier: 'other', free: false, preview: false },
  { id: 'llama-w-preview', name: 'Llama W preview', tier: 'other', free: true, preview: true },
];

/** An AiApi answering from the fixtures, recording each call. */
function fakeApi(over: Partial<Record<keyof AiApi, (...args: any[]) => Observable<unknown>>> = {}) {
  const api = {
    providers: vi.fn(() => of(PROVIDERS)),
    connections: vi.fn(() => of([CONNECTION])),
    settings: vi.fn(() => of(SETTINGS)),
    saveSettings: vi.fn((body: unknown) => of({ ...SETTINGS, ...(body as object) })),
    create: vi.fn(() => of(CONNECTION)),
    update: vi.fn(() => of(CONNECTION)),
    remove: vi.fn(() => of({ deleted: CONNECTION._id })),
    models: vi.fn(() => of({ ok: true, models: MODELS })),
    test: vi.fn(() => of({ ok: true, latencyMs: 300, model: 'llama-x' })),
    ask: vi.fn(() => of({ ok: true, text: 'الإجابة هنا', provider: 'groq', model: 'llama-x', connection: { _id: CONNECTION._id, name: 'Groq' }, inputTokens: 40, outputTokens: 20, latencyMs: 1200 })),
    // Written as it comes: the text so far, then the outcome (2026-12-03).
    askStream: vi.fn(() =>
      of(
        { kind: 'text', text: 'الإجابة' },
        { kind: 'done', outcome: { ok: true, text: 'الإجابة هنا', provider: 'groq', model: 'llama-x', connection: { _id: CONNECTION._id, name: 'Groq' }, inputTokens: 40, outputTokens: 20, latencyMs: 1200 } },
      ),
    ),
    usage: vi.fn(() => of(USAGE)),
    ...over,
  };
  return api as unknown as AiApi & Record<string, ReturnType<typeof vi.fn>>;
}

function configure(api: AiApi, granted: string[] = Object.values(PERM).filter((p) => p.startsWith('ai:'))) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: (p: string) => granted.includes(p), hasAny: () => true, hasAll: () => true } },
      { provide: AiApi, useValue: api },
    ] as never[],
  });
}

async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
  for (let i = 0; i < 3; i++) {
    fixture.detectChanges();
    await fixture.whenStable();
  }
  fixture.detectChanges();
}

async function renderPage(api: AiApi, granted?: string[]) {
  configure(api, granted);
  const fixture = TestBed.createComponent(AiPage);
  await settle(fixture);
  return fixture;
}

/** One tab with the page's state, loaded, as the page provides it. */
async function renderTab<T>(tab: Type<T>, api: AiApi, granted?: string[]) {
  configure(api, granted);
  TestBed.configureTestingModule({ providers: [AiState] });
  const state = TestBed.inject(AiState);
  state.load();
  const fixture = TestBed.createComponent(tab);
  await settle(fixture);
  return { fixture, state, host: fixture.nativeElement as HTMLElement };
}

const text = (host: HTMLElement) => host.textContent ?? '';
const click = (host: HTMLElement, selector: string) => (host.querySelector(`${selector} button`) as HTMLButtonElement | null)?.click();

describe('the AI page', () => {
  it('draws its three tabs — Try is inside Preferences — and the connections INSIDE the first one, never a key', async () => {
    const fixture = await renderPage(fakeApi());
    const host = fixture.nativeElement as HTMLElement;
    for (const tab of ['connections', 'preferences', 'usage']) expect(text(host)).toContain(`lis.ai.tabs.${tab}`);
    expect(text(host)).not.toContain('lis.ai.tabs.try');
    expect(host.querySelectorAll('[data-ai-connection]').length).toBe(1);
    expect(host.querySelector('[data-ai-default]')).not.toBeNull();
    expect(text(host)).toContain('…abcd');
    // The last test failed: said in words, with the provider's own.
    expect(host.querySelector('[data-ai-last-test="failed"]')?.textContent).toContain('lis.ai.reasons.invalid-key');
    expect(host.querySelector('[data-ai-last-test="failed"]')?.textContent).toContain('Invalid API Key');
  });

  it('Preferences holds the preferences AND the Try box, side by side', async () => {
    const fixture = await renderPage(fakeApi());
    const host = fixture.nativeElement as HTMLElement;
    const header = [...host.querySelectorAll<HTMLElement>('*')].find((el) => el.children.length === 0 && el.textContent?.trim() === 'lis.ai.tabs.preferences');
    (header?.closest('button, a, [role=tab], li') as HTMLElement | null ?? header)?.click();
    await settle(fixture);
    const both = host.querySelector('[data-ai-preferences-and-try]');
    expect(both?.querySelector('[data-ai-preferences]')).not.toBeNull();
    expect(both?.querySelector('[data-ai-try]')).not.toBeNull();
  });

  it('says so when it could not load, with a way to try again', async () => {
    const api = fakeApi({ providers: () => new Observable((s) => s.error(new Error('offline'))) });
    const host = (await renderPage(api)).nativeElement as HTMLElement;
    expect(host.querySelector('[data-ai-failed]')).not.toBeNull();
  });

  it('a person who may only look: no adding, no editing, no Try tab', async () => {
    const host = (await renderPage(fakeApi(), [PERM.aiView])).nativeElement as HTMLElement;
    expect(host.querySelector('[data-ai-add]')).toBeNull();
    expect(host.querySelector('[data-ai-edit]')).toBeNull();
    expect(host.querySelector('[data-ai-test-saved]')).toBeNull();
    expect(text(host)).not.toContain('lis.ai.tabs.try');
  });
});

describe('the AI connections', () => {
  it('adds one: provider, key, the key tested and its models listed BEFORE saving, then saved', async () => {
    const api = fakeApi({ connections: () => of([]) });
    const { fixture, host } = await renderTab(AiConnections, api);
    expect(host.querySelector('[data-ai-no-connections]')).not.toBeNull();
    click(host, '[data-ai-add]');
    await settle(fixture);
    expect(host.querySelector('[data-ai-form]')).not.toBeNull();
    // Where the key is made, for the provider chosen.
    expect(host.querySelector('[data-ai-key-help] a')?.getAttribute('href')).toBe('https://aistudio.google.com/apikey');

    const tab = fixture.componentInstance as unknown as { apiKey: { set(v: string): void }; model: { set(v: string): void } };
    tab.apiKey.set('AIza-the-key-12345');
    await settle(fixture);
    click(host, '[data-ai-load-models]');
    await settle(fixture);
    expect(api.models).toHaveBeenCalledWith({ provider: 'gemini', apiKey: 'AIza-the-key-12345' });
    // Free and paid ones: free only, and of the three choices the two that are free — the recommended one chosen already.
    expect(host.querySelector('[data-ai-free-only]')).not.toBeNull();
    expect([...host.querySelectorAll('[data-ai-tier]')].map((el) => el.getAttribute('data-ai-tier'))).toEqual(['recommended', 'fast']);
    expect(host.querySelector('[data-ai-tier="recommended"]')?.getAttribute('aria-pressed')).toBe('true');
    (host.querySelector('[data-ai-tier="fast"]') as HTMLButtonElement).click();
    await settle(fixture);

    click(host, '[data-ai-test]');
    await settle(fixture);
    expect(api.test).toHaveBeenCalledWith({ provider: 'gemini', apiKey: 'AIza-the-key-12345', model: 'llama-x-instant' });
    expect(host.querySelector('[data-ai-form-message]')?.textContent).toContain('lis.ai.form.testOkModel');

    click(host, '[data-ai-save]');
    await settle(fixture);
    expect(api.create).toHaveBeenCalledWith({ name: 'Google Gemini', provider: 'gemini', apiKey: 'AIza-the-key-12345', model: 'llama-x-instant' });
    expect(host.querySelector('[data-ai-form]')).toBeNull();
  });

  it('«free only»: switched off it offers the paid ones too; switched on again, a paid choice gives way to the recommended free one', async () => {
    const { fixture, host } = await renderTab(AiConnections, fakeApi({ connections: () => of([]) }));
    click(host, '[data-ai-add]');
    await settle(fixture);
    const tab = fixture.componentInstance as unknown as { apiKey: { set(v: string): void }; model(): string };
    tab.apiKey.set('AIza-the-key-12345');
    await settle(fixture);
    click(host, '[data-ai-load-models]');
    await settle(fixture);
    // The switch, as its change handler is called.
    (fixture.componentInstance as unknown as { setFreeOnly(v: boolean): void }).setFreeOnly(false);
    await settle(fixture);
    expect([...host.querySelectorAll('[data-ai-tier]')].map((el) => el.getAttribute('data-ai-tier'))).toEqual(['recommended', 'strong', 'fast']);
    (host.querySelector('[data-ai-tier="strong"]') as HTMLButtonElement).click();
    await settle(fixture);
    expect(tab.model()).toBe('mixtral-y');
    (fixture.componentInstance as unknown as { setFreeOnly(v: boolean): void }).setFreeOnly(true);
    await settle(fixture);
    expect(tab.model()).toBe('llama-x');
    // The full list: the free ones only, a preview marked.
    (host.querySelector('[data-ai-show-all]') as HTMLButtonElement).click();
    await settle(fixture);
    const rows = [...host.querySelectorAll('[data-ai-models] button')];
    expect(rows.map((row) => row.textContent?.trim().split(/\s+/)[0])).toEqual(['Llama', 'Llama', 'Llama']);
    expect(host.querySelector('[data-ai-models]')?.textContent).toContain('lis.ai.form.preview');
  });

  it('a provider with nothing free says so, and offers no switch', async () => {
    const paid = MODELS.map((m) => ({ ...m, free: false }));
    const { fixture, host } = await renderTab(AiConnections, fakeApi({ connections: () => of([]), models: () => of({ ok: true, models: paid }) }));
    click(host, '[data-ai-add]');
    await settle(fixture);
    (fixture.componentInstance as unknown as { apiKey: { set(v: string): void } }).apiKey.set('sk-the-key-12345');
    await settle(fixture);
    click(host, '[data-ai-load-models]');
    await settle(fixture);
    expect(host.querySelector('[data-ai-free-only]')).toBeNull();
    expect(host.querySelector('[data-ai-no-free]')).not.toBeNull();
  });

  it('opening a connection lists its models at once, and replaces a saved model that cannot chat — saying so', async () => {
    const api = fakeApi({ connections: () => of([{ ...CONNECTION, model: 'gemini-x-native-audio' }]) });
    const { fixture, host } = await renderTab(AiConnections, api);
    click(host, '[data-ai-edit]');
    await settle(fixture);
    expect(api.models).toHaveBeenCalledWith({ connectionId: CONNECTION._id });
    expect((fixture.componentInstance as unknown as { model(): string }).model()).toBe('llama-x');
    expect(host.querySelector('[data-ai-form-message]')?.textContent).toContain('lis.ai.form.replacedModel');
  });

  it('edits one without ever having its key: a blank key keeps the saved one', async () => {
    const api = fakeApi();
    const { fixture, host } = await renderTab(AiConnections, api);
    click(host, '[data-ai-edit]');
    await settle(fixture);
    // Its own model is in the list: kept, nothing said.
    expect((fixture.componentInstance as unknown as { model(): string }).model()).toBe('llama-x');
    expect(host.querySelector('[data-ai-form-message]')).toBeNull();
    const tab = fixture.componentInstance as unknown as { model: { set(v: string): void } };
    tab.model.set('mixtral-y');
    await settle(fixture);
    click(host, '[data-ai-test]');
    await settle(fixture);
    expect(api.test).toHaveBeenCalledWith({ connectionId: CONNECTION._id, model: 'mixtral-y' });
    click(host, '[data-ai-save]');
    await settle(fixture);
    expect(api.update).toHaveBeenCalledWith(CONNECTION._id, { name: 'Groq', model: 'mixtral-y' });
  });

  it('a delete takes two presses', async () => {
    const api = fakeApi();
    const { fixture, host } = await renderTab(AiConnections, api);
    click(host, '[data-ai-delete]');
    await settle(fixture);
    expect(api.remove).not.toHaveBeenCalled();
    expect(host.querySelector('[data-ai-delete]')?.textContent).toContain('lis.ai.connections.confirmDelete');
    click(host, '[data-ai-delete]');
    await settle(fixture);
    expect(api.remove).toHaveBeenCalledWith(CONNECTION._id);
  });

  it('Cloudflare asks for its account id, and nothing is tried without one', async () => {
    const { fixture, host } = await renderTab(AiConnections, fakeApi({ connections: () => of([]) }));
    click(host, '[data-ai-add]');
    await settle(fixture);
    const tab = fixture.componentInstance as unknown as { pickProvider(id: string): void; apiKey: { set(v: string): void }; canReach(): boolean };
    tab.pickProvider('cloudflare');
    tab.apiKey.set('cf-token-1234567890');
    await settle(fixture);
    expect(host.querySelector('[data-ai-account]')).not.toBeNull();
    expect(tab.canReach()).toBe(false);
  });
});

describe('the AI preferences', () => {
  it('shows the saved ones, saves a change with the default connection, and shows what the AI is told', async () => {
    const api = fakeApi();
    const { fixture, host } = await renderTab(AiPreferencesTab, api);
    expect(host.querySelector('[data-ai-language]')).not.toBeNull();
    expect(host.querySelectorAll('[data-ai-format]').length).toBe(3);
    expect(host.querySelector('[data-ai-preview] pre')?.textContent).toContain('Space Lab');
    const tab = fixture.componentInstance as unknown as { set(k: string, v: unknown): void; pickDefault(id: string): void };
    tab.set('language', 'en');
    tab.set('headings', true);
    tab.pickDefault(CONNECTION._id);
    await settle(fixture);
    click(host, '[data-ai-save-preferences]');
    await settle(fixture);
    expect(api.saveSettings).toHaveBeenCalledWith({ ...SETTINGS.preferences, language: 'en', headings: true, defaultConnection: CONNECTION._id });
  });
});

describe('Try it', () => {
  it('asks through the gateway and shows the answer with its model, tokens and time', async () => {
    const api = fakeApi();
    const { fixture, host } = await renderTab(AiTry, api);
    const tab = fixture.componentInstance as unknown as { prompt: { set(v: string): void } };
    tab.prompt.set('ما هو HbA1c؟');
    await settle(fixture);
    click(host, '[data-ai-ask]');
    await settle(fixture);
    expect(api.askStream).toHaveBeenCalledWith('ما هو HbA1c؟', null);
    expect(host.querySelector('[data-ai-answer]')?.textContent).toContain('الإجابة هنا');
    expect(host.querySelector('[data-ai-answer-meta]')?.textContent).toContain('llama-x');
  });

  it('a provider’s refusal is said, in words', async () => {
    const api = fakeApi({ askStream: () => of({ kind: 'done', outcome: { ok: false, reason: 'rate-limited', detail: 'Rate limit reached' } }) });
    const { fixture, host } = await renderTab(AiTry, api);
    (fixture.componentInstance as unknown as { prompt: { set(v: string): void } }).prompt.set('x');
    await settle(fixture);
    click(host, '[data-ai-ask]');
    await settle(fixture);
    expect(host.querySelector('[data-ai-try-failed]')?.textContent).toContain('lis.ai.reasons.rate-limited');
  });

  it('with no connection ready, says where to make one', async () => {
    const { host } = await renderTab(AiTry, fakeApi({ connections: () => of([{ ...CONNECTION, model: '' }]) }));
    expect(host.querySelector('[data-ai-try-none]')).not.toBeNull();
  });
});

describe('the AI usage', () => {
  it('draws the totals, a bar per day, the table by connection and the latest requests', async () => {
    const { host } = await renderTab(AiUsageTab, fakeApi());
    expect(host.querySelector('[data-ai-usage-totals]')).not.toBeNull();
    expect(host.querySelectorAll('[data-ai-usage-days] > div').length).toBe(2);
    expect(host.querySelectorAll('[data-ai-usage-by-connection] tbody tr').length).toBe(1);
    expect(host.querySelector('[data-ai-usage-recent]')?.textContent).toContain('المدير');
  });
});

describe('every word the AI page shows', () => {
  const sources = (import.meta as any).glob(['./*.ts', '!./*.spec.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const literal = new Set<string>();
  for (const source of Object.values(sources)) for (const match of source.matchAll(/['`](lis\.ai\.[A-Za-z0-9.-]+[A-Za-z0-9])['`]/g)) literal.add(match[1]);
  const family = (prefix: string, names: readonly string[]) => names.map((name) => `lis.ai.${prefix}.${name}`);
  const built = [
    ...family('tabs', ['connections', 'preferences', 'try', 'usage']),
    ...family('language', AI_LANGUAGES),
    ...family('tone', AI_TONES),
    ...family('length', AI_LENGTHS),
    ...family('format', ['bullets', 'headings', 'examples']),
    ...family('tier', ['recommended', 'strong', 'fast', 'other']),
    ...family('tier', ['recommendedHint', 'strongHint', 'fastHint', 'otherHint']),
    ...family('reasons', AI_REASONS),
    ...family('usage.purposes', ['try', 'test']),
  ];
  const at = (bundle: unknown, key: string) => key.split('.').reduce<unknown>((value, part) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined), bundle);

  it('reads its sources (or this check checks nothing)', () => {
    expect(Object.keys(sources).length).toBeGreaterThanOrEqual(6);
    expect(literal.size).toBeGreaterThan(40);
  });

  it('is in both bundles', () => {
    const missing: string[] = [];
    for (const key of [...literal].filter((key) => !key.endsWith('.')).concat(built)) {
      for (const [lang, bundle] of [['en', enBundle], ['ar', arBundle]] as const) {
        const value = at(bundle, key);
        if (typeof value !== 'string' || !value.trim()) missing.push(`${lang}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
