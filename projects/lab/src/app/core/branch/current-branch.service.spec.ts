import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { AuthService } from '../auth/auth.service';
import { BranchChip } from '../layout/components/branch-chip/branch-chip';
import { FeaturesService, InitResponse } from '../system/features.service';
import { CurrentBranchService } from './current-branch.service';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const LAB = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const MAIN = '111111111111111111111111';
const NORTH = '222222222222222222222222';
const SOUTH = '333333333333333333333333';
const branch = (id: string, en: string) => ({ _id: id, name: { ar: en, en }, code: en.toUpperCase() });

function setUp(pins: string[] = [], branches: InitResponse['branches'] | null = [branch(MAIN, 'Main'), branch(NORTH, 'North'), branch(SOUTH, 'South')]) {
  const init = signal<InitResponse | null>(branches ? { branches } : null);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      { provide: AuthService, useValue: { tenantInfo: signal({ _id: LAB }), user: signal({ branchesIds: pins }) } },
      { provide: FeaturesService, useValue: { init } },
    ] as never[],
  });
  return { service: TestBed.inject(CurrentBranchService), init };
}

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe('this device’s branch', () => {
  it('starts on nothing in a laboratory of several branches, and on the one this device chose after', () => {
    const { service } = setUp();
    expect(service.id()).toBeNull();
    expect(service.choosable()).toBe(true);

    service.choose(branch(NORTH, 'North'));
    expect(service.id()).toBe(NORTH);
    // Remembered for this laboratory, on this device.
    expect(localStorage.getItem(`space-lab-branch:${LAB}`)).toContain(NORTH);
    expect(setUp().service.id()).toBe(NORTH);
  });

  it('takes the only branch there is — the laboratory’s, or the user’s only pin', () => {
    expect(setUp([], [branch(MAIN, 'Main')]).service.id()).toBe(MAIN);
    const pinned = setUp([SOUTH]).service;
    expect(pinned.id()).toBe(SOUTH);
    expect(pinned.choosable()).toBe(false);
  });

  it('drops a choice the user may not use, or that the laboratory no longer has', () => {
    setUp().service.choose(branch(NORTH, 'North'));
    expect(setUp([MAIN, SOUTH]).service.id()).toBeNull(); // pinned elsewhere: no wrong default
    expect(setUp([], [branch(MAIN, 'Main'), branch(SOUTH, 'South')]).service.id()).toBeNull(); // North retired
  });

  it('before /init answers, trusts the device’s choice — the server checks it anyway', () => {
    setUp().service.choose(branch(NORTH, 'North'));
    const { service, init } = setUp([], null);
    expect(service.id()).toBe(NORTH);
    init.set({ branches: [branch(MAIN, 'Main'), branch(SOUTH, 'South')] });
    expect(service.id()).toBeNull();
  });

  it('keeps each laboratory’s choice apart', () => {
    setUp().service.choose(branch(NORTH, 'North'));
    expect(localStorage.getItem('space-lab-branch:bbbbbbbbbbbbbbbbbbbbbbbb')).toBeNull();
  });
});

describe('the header’s branch chip', () => {
  it('asks for a choice, then shows it — and is absent where there is nothing to choose', async () => {
    setUp();
    const fixture = TestBed.createComponent(BranchChip);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-branch-none]')).toBeTruthy();

    TestBed.inject(CurrentBranchService).choose(branch(SOUTH, 'South'));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(host.querySelector('[data-branch-current]')?.textContent).toContain('South');

    setUp([], [branch(MAIN, 'Main')]);
    const single = TestBed.createComponent(BranchChip);
    single.detectChanges();
    expect((single.nativeElement as HTMLElement).querySelector('[data-branch-chip]')).toBeNull();
  });

  it('has its copy in both languages', () => {
    type Bundle = { lis: { branch: Record<string, string> } };
    expect(Object.keys((enBundle as unknown as Bundle).lis.branch).sort()).toEqual(Object.keys((arBundle as unknown as Bundle).lis.branch).sort());
  });
});
