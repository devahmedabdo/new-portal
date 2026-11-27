import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AnalyserNetworkCheck, AnalyserNetworkInput, DesktopService, SpaceDesktop } from '../../../core/desktop/desktop';
import { AnalyserNetworkPanel } from './analyser-network-panel';
import { NetworkSettings, checkable, networkProblems } from './network-settings';

/**
 * The analyser's network on its form (D33): what to type into the analyser,
 * everywhere; and in the desktop app, this PC read and set up.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** The Finecare as the laboratory that asked for this cabled it. */
const FINECARE: NetworkSettings = { role: 'server', port: 8004, protocol: 'hl7', deviceIp: '192.168.8.50', mask: '255.255.255.0', gateway: '192.168.8.60', lisIp: '192.168.8.60' };

describe('the analyser’s network, checked as it is typed', () => {
  it('finds the mistakes that leave an analyser unreachable', () => {
    expect(networkProblems(FINECARE)).toEqual({});
    expect(networkProblems({ ...FINECARE, lisIp: '192.168.9.60' })).toEqual({ lisIp: 'other-network' });
    expect(networkProblems({ ...FINECARE, lisIp: '192.168.8.50' })).toEqual({ lisIp: 'same-as-device' });
    expect(networkProblems({ ...FINECARE, deviceIp: '192.168.8' })).toEqual({ deviceIp: 'ip' });
    expect(networkProblems({ ...FINECARE, port: 80 })).toEqual({ port: 'port' });
    expect(networkProblems({ ...FINECARE, gateway: '10.0.0.1' })).toEqual({ gateway: 'gateway-outside' });
    expect(networkProblems({ ...FINECARE, mask: '255.0.255.0' })).toEqual({ mask: 'mask' });
  });

  it('checks the PC only when both addresses and the port are there — a gateway warning does not stop it', () => {
    expect(checkable(FINECARE)).toBe(true);
    expect(checkable({ ...FINECARE, gateway: '10.0.0.1' })).toBe(true);
    expect(checkable({ ...FINECARE, lisIp: '' })).toBe(false);
    expect(checkable({ ...FINECARE, port: null })).toBe(false);
  });
});

function render(desktop: Partial<DesktopService>, settings: NetworkSettings = FINECARE, instrumentId: string | null = 'i1') {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      { provide: DesktopService, useValue: { present: false, bridge: null, ...desktop } },
    ] as never[],
  });
  const fixture = TestBed.createComponent(AnalyserNetworkPanel);
  fixture.componentRef.setInput('settings', settings);
  fixture.componentRef.setInput('instrumentId', instrumentId);
  fixture.componentRef.setInput('name', 'Finecare');
  fixture.detectChanges();
  return fixture;
}

async function settle(fixture: ReturnType<typeof render>) {
  for (let i = 0; i < 3; i++) {
    await fixture.whenStable();
    fixture.detectChanges();
  }
  return fixture.nativeElement as HTMLElement;
}

describe('the analyser network panel', () => {
  it('in a browser: what to type into the analyser, and where the PC is checked', async () => {
    const host = await settle(render({}));
    const rows = [...host.querySelectorAll('[data-network-row]')].map((row) => [row.getAttribute('data-network-row'), row.querySelector('bdi')?.textContent]);
    expect(rows).toEqual([
      ['deviceIp', '192.168.8.50'],
      ['mask', '255.255.255.0'],
      ['gateway', '192.168.8.60'],
      ['lisIp', '192.168.8.60'],
      ['lisPort', '8004'],
      ['protocol', 'HL7 · TCP'],
    ]);
    expect(host.querySelector('[data-network-browser]')).not.toBeNull();
    expect(host.querySelector('[data-network-pc]')).toBeNull();
  });

  it('shows a mistake where it is typed', async () => {
    const host = await settle(render({}, { ...FINECARE, lisIp: '192.168.9.60' }));
    expect(host.querySelector('[data-network-problem="lisIp"]')?.textContent).toContain('lis.instruments.network.problems.other-network');
  });

  it('on a shell from before: what to set, and no button', async () => {
    const old = { version: 1, status: () => Promise.resolve(null), onStatus: () => () => undefined } as unknown as SpaceDesktop;
    const host = await settle(render({ present: true, bridge: old }));
    expect(host.querySelector('[data-network-old-shell]')).not.toBeNull();
    expect(host.querySelector('[data-network-apply]')).toBeNull();
  });

  it('in the desktop app: reads this PC, shows each part, and sets up only what is missing', async () => {
    vi.useFakeTimers();
    const missing: AnalyserNetworkCheck = {
      ok: true,
      address: { ok: false, adapter: null, otherOnNetwork: null },
      firewall: { ok: false, how: 'missing', network: 'public', rule: null, blockedByApp: [], blockedByOther: [] },
      adapters: [{ alias: 'Ethernet', description: 'Realtek', status: 'Up', dhcp: true, category: 'Public', addresses: ['192.168.1.10/24'], suggested: true }],
      ruleName: 'Space Lab Analyser (TCP 8004)',
    };
    const done = { ...missing, address: { ok: true, adapter: 'Ethernet', otherOnNetwork: null }, firewall: { ...missing.firewall!, ok: true, how: 'rule' as const, rule: 'Space Lab Analyser (TCP 8004)' } };
    const asked: AnalyserNetworkInput[] = [];
    const bridge = {
      version: 1,
      status: () => Promise.resolve({ instruments: [{ id: 'i1', name: 'Finecare', protocol: 'hl7', transport: 'tcp', line: ':8004 ←', state: 'listening', error: '', lastMessageAt: null }] }),
      onStatus: () => () => undefined,
      analyserNetwork: (input: AnalyserNetworkInput) => (asked.push(input), Promise.resolve(missing)),
      setUpAnalyserNetwork: (input: AnalyserNetworkInput) => (asked.push(input), Promise.resolve({ ok: true, firewall: 'added', address: 'added', check: done })),
    } as unknown as SpaceDesktop;

    const fixture = render({ present: true, bridge });
    await vi.advanceTimersByTimeAsync(900); // read once the settings settle — never per keystroke
    vi.useRealTimers();
    let host = await settle(fixture);

    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ role: 'server', port: 8004, deviceIp: '192.168.8.50', lisIp: '192.168.8.60', adapter: undefined });
    expect([...host.querySelectorAll('[data-check]')].map((li) => li.getAttribute('data-check'))).toEqual(['address', 'firewall', 'connector']);
    expect(host.querySelector('[data-check="firewall"]')!.textContent).toContain('lis.instruments.network.firewall.missing');
    expect(host.querySelector('[data-check="connector"]')!.textContent).toContain('lis.instruments.network.connector.listening.server');
    expect(host.querySelector('[data-network-adapter]')).not.toBeNull();

    // The shell's suggestion is taken, and the button sends it.
    (host.querySelector('[data-network-apply]') as HTMLElement).querySelector('button')!.click();
    host = await settle(fixture);
    expect(asked[1]).toMatchObject({ adapter: 'Ethernet', name: 'Finecare' });
    expect(host.querySelector('[data-network-outcome]')!.textContent).toContain('lis.instruments.network.outcome.done');
    expect(host.querySelector('[data-check="firewall"]')!.textContent).toContain('lis.instruments.network.firewall.rule');
    expect(host.querySelector('[data-network-apply]')).toBeNull();
  });

  it('another address on the analyser’s network is offered, not added to', async () => {
    vi.useFakeTimers();
    const other: AnalyserNetworkCheck = {
      ok: true,
      address: { ok: false, adapter: null, otherOnNetwork: { adapter: 'Ethernet', ip: '192.168.8.61' } },
      firewall: { ok: true, how: 'rule', network: 'private', rule: 'Finecare LIS 8004', blockedByApp: [], blockedByOther: [] },
      adapters: [],
    };
    const bridge = {
      version: 1,
      status: () => Promise.resolve(null),
      onStatus: () => () => undefined,
      analyserNetwork: () => Promise.resolve(other),
      setUpAnalyserNetwork: () => Promise.reject(new Error('not expected')),
    } as unknown as SpaceDesktop;
    const fixture = render({ present: true, bridge });
    await vi.advanceTimersByTimeAsync(900);
    vi.useRealTimers();
    const host = await settle(fixture);
    const used: string[] = [];
    fixture.componentInstance.useLisIp.subscribe((ip) => used.push(ip));
    (host.querySelector('[data-network-use-ip]') as HTMLElement).querySelector('button')!.click();
    expect(used).toEqual(['192.168.8.61']);
    expect(host.querySelector('[data-network-apply]')).toBeNull();
    expect(host.querySelector('[data-network-not-held]')).not.toBeNull();
  });
});
