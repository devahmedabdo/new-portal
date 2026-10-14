import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ModalService } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { localDateKey } from '../../core/dates';
import { dbKey } from '../../core/local-db';
import { ExerciseLog, PlannedExercise } from '../../core/models';
import { weekdayOf } from '../../core/training/plan';
import { encodePlan } from '../../core/training/plan-share';
import { DayPlan } from '../today/day-plan';
import { PlanImportModal } from './plan-import-modal';
import { PlanPage } from './plan-page';
import { PlanShareModal } from './plan-share-modal';

/**
 * The weekly plan's screens render in the states a user meets, and "done"
 * writes what it says it writes. Keys come back as-is from the echo loader,
 * so each case asserts which branch rendered.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const TODAY = localDateKey();
const WEEKDAY = weekdayOf(TODAY);

const planned = (id: string, exerciseId: string, name: string, sets: PlannedExercise['sets'], order: number): PlannedExercise => ({
  id,
  weekday: WEEKDAY,
  order,
  exerciseId,
  name,
  target: 'pectorals',
  equipment: 'barbell',
  sets,
  createdAt: '',
  updatedAt: '',
});

const PLAN = [
  planned('p1', '0025', 'barbell bench press', [{ weight: 60, reps: 12 }, { weight: 70, reps: 10 }], 0),
  planned('p2', '0043', 'barbell full squat', [{ weight: 80, reps: 10 }, { weight: 90, reps: 8 }, { weight: 90, reps: 8 }], 1),
  planned('p3', '0001', 'push up', [{ weight: null, reps: 20 }], 2),
];

function setUp(extra: unknown[] = []): void {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: SwUpdate, useValue: { isEnabled: false, versionUpdates: EMPTY } },
      ...extra,
    ] as never[],
  });
}

function render<T>(component: Type<T>, inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(component);
  for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  return { fixture, root, text: () => root.textContent ?? '' };
}

const buttons = (root: HTMLElement, label: string) => [...root.querySelectorAll('button')].filter((b) => b.textContent?.trim() === label);

const dialog = (data: unknown) => [
  { provide: DIALOG_DATA, useValue: data },
  {
    provide: DialogRef,
    useValue: {
      disableClose: false,
      backdropClick: new Subject<MouseEvent>(),
      keydownEvents: new Subject<KeyboardEvent>(),
      close: () => undefined,
      closed: EMPTY,
    },
  },
];
const storedLogs = (): ExerciseLog[] => JSON.parse(localStorage.getItem(dbKey('exerciseLogs')) ?? '[]');

beforeEach(() => localStorage.clear());

describe('the plan page', () => {
  it('renders an empty week: seven days, today a rest day', () => {
    setUp();
    const { root, text } = render(PlanPage);
    expect(root.querySelectorAll('[role="tab"]')).toHaveLength(7);
    expect(root.querySelector('[role="tab"][aria-selected="true"]')).not.toBeNull();
    expect(text()).toContain('fit.plan.emptyTitle');
    expect(text()).not.toContain('fit.plan.copyTo');
  });

  it("renders today's plan with every set editable", () => {
    localStorage.setItem(dbKey('plan'), JSON.stringify(PLAN));
    setUp();
    const { root, text } = render(PlanPage);
    expect(text()).toContain('Barbell Bench Press');
    expect(text()).toContain('fit.plan.copyTo');
    // Two + three + one sets, a weight, a reps and an RIR field each.
    expect(root.querySelectorAll('input.fit-input')).toHaveLength(18);
    expect((root.querySelector('input.fit-input') as HTMLInputElement).value).toBe('60');
  });

  it('opens on the day in the address', () => {
    localStorage.setItem(dbKey('plan'), JSON.stringify(PLAN));
    const other = (WEEKDAY + 1) % 7;
    setUp([{ provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ day: String(other) })), fragment: of(null) } }]);
    const { text } = render(PlanPage);
    expect(text()).toContain('fit.plan.emptyTitle');
    expect(text()).not.toContain('Barbell Bench Press');
  });

  it('saves a set as it is typed', () => {
    localStorage.setItem(dbKey('plan'), JSON.stringify(PLAN));
    setUp();
    const { root } = render(PlanPage);
    const reps = root.querySelectorAll('input.fit-input')[1] as HTMLInputElement;
    reps.value = '15';
    reps.dispatchEvent(new Event('input'));
    const saved: PlannedExercise[] = JSON.parse(localStorage.getItem(dbKey('plan')) ?? '[]');
    expect(saved.find((p) => p.id === 'p1')?.sets[0]).toEqual({ weight: 60, reps: 15 });
  });

  it('saves a target RIR, explains it on a tap, and clears it when the field is left empty', () => {
    localStorage.setItem(dbKey('plan'), JSON.stringify(PLAN));
    setUp();
    const { fixture, root, text } = render(PlanPage);
    const rir = root.querySelectorAll('input.fit-input')[2] as HTMLInputElement;
    rir.value = '2';
    rir.dispatchEvent(new Event('input'));
    const saved = () => (JSON.parse(localStorage.getItem(dbKey('plan')) ?? '[]') as PlannedExercise[]).find((p) => p.id === 'p1')!.sets[0];
    expect(saved()).toEqual({ weight: 60, reps: 12, rir: 2 });

    rir.value = '';
    rir.dispatchEvent(new Event('change'));
    expect(saved()).toEqual({ weight: 60, reps: 12, rir: null });

    expect(text()).not.toContain('fit.plan.rirHelp');
    ([...root.querySelectorAll('button')].find((b) => b.textContent?.includes('fit.log.rir')) as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(text()).toContain('fit.plan.rirHelp');
  });

  it('offers sharing only once there is a plan to share, and importing always', () => {
    setUp();
    const empty = render(PlanPage);
    expect(buttons(empty.root, 'fit.share.open')[0].disabled).toBe(true);
    expect(buttons(empty.root, 'fit.import.open')[0].disabled).toBe(false);

    localStorage.setItem(dbKey('plan'), JSON.stringify(PLAN));
    setUp();
    expect(buttons(render(PlanPage).root, 'fit.share.open')[0].disabled).toBe(false);
  });

  it('offers a plan opened from a link, and takes the link out of the address', () => {
    setUp([{ provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({})), fragment: of('share=zAbCdEf12345') } }]);
    const open = vi.spyOn(TestBed.inject(ModalService), 'open').mockReturnValue({ closed: EMPTY } as never);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    render(PlanPage);
    expect(open).toHaveBeenCalledWith(PlanImportModal, { data: { token: 'zAbCdEf12345' } }, 'top');
    expect(navigate).toHaveBeenCalledWith([], { queryParamsHandling: 'preserve', replaceUrl: true });
  });
});

describe('sharing the plan', () => {
  it('makes a link to the plan and offers the calendar file', async () => {
    localStorage.setItem(dbKey('plan'), JSON.stringify(PLAN));
    setUp(dialog(null));
    const { fixture, root, text } = render(PlanShareModal);
    // The calendar needs no link; the link is built asynchronously, and its buttons come with it.
    expect(text()).toContain('fit.share.calendarButton');
    expect(text()).not.toContain('fit.share.whatsapp');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect((root.querySelector('input[readonly]') as HTMLInputElement | null)?.value).toMatch(/\/exercises\/plan#share=z[\w-]+$/);
    });
    expect(text()).toContain('fit.share.whatsapp');
  });
});

describe('importing a plan', () => {
  it('shows a shared plan day by day, warns it replaces this one, and replaces it', async () => {
    localStorage.setItem(dbKey('plan'), JSON.stringify([{ ...PLAN[0], weekday: (WEEKDAY + 3) % 7 }]));
    const shared = PLAN.map((p) => ({ ...p, sets: p.sets.map((s) => ({ ...s, rir: 1 })) }));
    const token = await encodePlan(shared);
    setUp(dialog({ token }));
    const { fixture, root, text } = render(PlanImportModal);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text()).toContain('Barbell Full Squat');
    });
    expect(text()).toContain('80×10 RIR 1');
    expect(text()).toContain('fit.import.replaces');

    buttons(root, 'fit.import.apply')[0].click();
    const saved: PlannedExercise[] = JSON.parse(localStorage.getItem(dbKey('plan')) ?? '[]');
    expect(saved.map((p) => p.exerciseId).sort()).toEqual(['0001', '0025', '0043']);
    expect(saved.every((p) => p.weekday === WEEKDAY)).toBe(true);
  });

  it('asks for a link when none was opened, and says so when one is not a plan', async () => {
    setUp(dialog({ token: null }));
    const { fixture, root, text } = render(PlanImportModal);
    expect(text()).toContain('fit.import.hint');
    const area = root.querySelector('textarea') as HTMLTextAreaElement;
    area.value = 'https://example.com/not-a-plan';
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    buttons(root, 'fit.import.read')[0].click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text()).toContain('fit.import.invalid');
    });
  });
});

describe("today's plan", () => {
  it('invites a plan when there is none', () => {
    setUp();
    const { text } = render(DayPlan, { date: TODAY });
    expect(text()).toContain('fit.plan.intro');
    expect(text()).toContain('fit.plan.create');
  });

  it('says rest when the plan has nothing for the day', () => {
    localStorage.setItem(dbKey('plan'), JSON.stringify([{ ...PLAN[0], weekday: (WEEKDAY + 1) % 7 }]));
    setUp();
    const { text } = render(DayPlan, { date: TODAY });
    expect(text()).toContain('fit.plan.restToday');
  });

  it('logs the planned sets exactly on "done", then shows the entry logged', () => {
    localStorage.setItem(dbKey('plan'), JSON.stringify(PLAN));
    setUp();
    const { fixture, root, text } = render(DayPlan, { date: TODAY });
    expect(text()).toContain('60×12 · 70×10');
    expect(text()).toContain('fit.plan.doneAll');

    buttons(root, 'fit.plan.done')[0].click();
    fixture.detectChanges();

    const logs = storedLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ date: TODAY, exerciseId: '0025', planId: 'p1' });
    expect(logs[0].sets).toEqual([{ weight: 60, reps: 12 }, { weight: 70, reps: 10 }]);
    expect(text()).toContain('fit.plan.logged');
    expect(buttons(root, 'fit.plan.done')).toHaveLength(2);
  });

  it('logs the rest in the plan order with "done all"', () => {
    localStorage.setItem(dbKey('plan'), JSON.stringify(PLAN));
    setUp();
    const { fixture, root, text } = render(DayPlan, { date: TODAY });
    const all = [...root.querySelectorAll('button')].find((b) => b.textContent?.includes('fit.plan.doneAll'));
    all!.click();
    fixture.detectChanges();

    const logs = storedLogs().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    expect(logs.map((l) => l.planId)).toEqual(['p1', 'p2', 'p3']);
    expect(logs[2].sets).toEqual([{ weight: null, reps: 20 }]);
    expect(text()).toContain('fit.plan.allDone');
  });

  it('will not log an entry whose reps are missing', () => {
    localStorage.setItem(dbKey('plan'), JSON.stringify([planned('p1', '0025', 'barbell bench press', [{ weight: 60, reps: null }], 0)]));
    setUp();
    const { root, text } = render(DayPlan, { date: TODAY });
    expect(text()).toContain('fit.plan.needsReps');
    const done = buttons(root, 'fit.plan.done')[0];
    expect(done.disabled).toBe(true);
  });

  it('counts the same exercise added by hand as done', () => {
    localStorage.setItem(dbKey('plan'), JSON.stringify(PLAN));
    localStorage.setItem(
      dbKey('exerciseLogs'),
      JSON.stringify([{ id: 'l1', date: TODAY, exerciseId: '0043', name: 'barbell full squat', target: '', equipment: '', sets: [{ weight: 80, reps: 10 }], createdAt: '', updatedAt: '' }]),
    );
    setUp();
    const { root } = render(DayPlan, { date: TODAY });
    expect(buttons(root, 'fit.plan.done')).toHaveLength(2);
  });
});
