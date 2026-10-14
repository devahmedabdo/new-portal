import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { EXERCISES_URL, ExerciseCatalog } from './core/exercises/exercise-catalog';
import { Shell } from './core/layout/shell';
import { dbKey } from './core/local-db';
import { Exercise, Meal, UserProfile } from './core/models';
import { ExerciseDetailPage } from './modules/exercises/exercise-detail-page';
import { ExercisesPage } from './modules/exercises/exercises-page';
import { FoodFormModal } from './modules/foods/food-form-modal';
import { FoodsPage } from './modules/foods/foods-page';
import { MealFormModal } from './modules/meal/meal-form-modal';
import { ReadBackup, readBackup } from './core/backup/backup';
import { ProfilePage } from './modules/profile/profile-page';
import { RestoreModal } from './modules/profile/restore-modal';
import { TodayPage } from './modules/today/today-page';
import { DayExercises } from './modules/today/day-exercises';
import { DayMeasurements } from './modules/today/day-measurements';
import { ExercisePickerModal } from './modules/today/exercise-picker-modal';
import { addDays, localDateKey } from './core/dates';
import { ReportPage } from './modules/report/report-page';
import { LineChart } from './shared/line-chart/line-chart';

/**
 * Every screen and modal renders, in the states a user actually meets.
 *
 * The only check that catches a broken template — a control name with a dot
 * in it, a binding to an output that does not exist — is rendering it: the
 * build and the type-checker pass all of those. Each case also asserts the
 * BRANCH it meant to reach rendered (translation keys come back as-is from
 * the echo loader), so a test cannot pass by rendering the wrong half of an
 * `@if`.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const TODAY = localDateKey();

const PROFILE: UserProfile = {
  name: 'Ahmed',
  weightKg: 82,
  heightCm: 178,
  age: 29,
  gender: 'male',
  activity: 'moderate',
  goal: 'muscle',
  calorieOverride: null,
  proteinOverride: null,
  carbsOverride: 100,
  fatOverride: null,
  updatedAt: '',
};

/** 500 g of rice: 140 g of carbs, against the 100 g limit above. */
const RICE_MEAL: Meal = {
  id: 'meal-1',
  date: TODAY,
  type: 'lunch',
  items: [
    {
      id: 'item-1',
      foodId: 'builtin-rice',
      name: { ar: 'أرز أبيض مطبوخ', en: 'White rice (cooked)' },
      unit: 'g',
      per: 100,
      values: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 },
      quantity: 500,
    },
  ],
  note: '',
  createdAt: '2026-09-27T12:00:00.000Z',
  updatedAt: '2026-09-27T12:00:00.000Z',
};

const EXERCISES: Exercise[] = [
  {
    id: '0025',
    name: 'barbell bench press',
    category: 'chest',
    body_part: 'chest',
    equipment: 'barbell',
    instructions: { en: 'Lie down. Press.' },
    instruction_steps: { en: ['Lie down on the bench.', 'Press the bar up.'], es: ['Túmbate.', 'Empuja.'] },
    muscle_group: 'chest',
    secondary_muscles: ['triceps', 'shoulders'],
    target: 'pectorals',
    image: 'images/0025.jpg',
    gif_url: 'videos/0025.gif',
  },
  {
    id: '0043',
    name: 'barbell full squat',
    category: 'upper legs',
    body_part: 'upper legs',
    equipment: 'barbell',
    instructions: { en: 'Squat.' },
    instruction_steps: { en: ['Squat down.'] },
    muscle_group: 'quadriceps',
    secondary_muscles: [],
    target: 'glutes',
    image: 'images/0043.jpg',
    gif_url: 'videos/0043.gif',
  },
];

function setUp(extra: unknown[] = []): void {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      // No worker in a test; PwaService only reads these two.
      { provide: SwUpdate, useValue: { isEnabled: false, versionUpdates: EMPTY } },
      ...extra,
    ] as never[],
  });
}

function render<T>(component: Type<T>) {
  const fixture = TestBed.createComponent(component);
  fixture.detectChanges();
  return { fixture, text: () => (fixture.nativeElement as HTMLElement).textContent ?? '' };
}

function renderWith<T>(component: Type<T>, inputs: Record<string, unknown>) {
  const fixture = TestBed.createComponent(component);
  for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
  fixture.detectChanges();
  return { fixture, text: () => (fixture.nativeElement as HTMLElement).textContent ?? '' };
}

const click = (root: HTMLElement, label: string) => {
  const button = [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
  if (!button) throw new Error('no button: ' + label);
  button.click();
};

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

const route = (id: string) => ({ provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id })) } });

beforeEach(() => localStorage.clear());

describe('the shell', () => {
  it('renders the header and the five tabs', () => {
    setUp();
    const { fixture, text } = render(Shell);
    expect(fixture.nativeElement.querySelectorAll('nav a')).toHaveLength(5);
    expect(text()).toContain('fit.nav.report');
    expect(text()).toContain('fit.nav.exercises');
  });
});

describe('Today', () => {
  it('renders a fresh install: asks for the profile, shows the empty state', () => {
    setUp();
    const { text } = render(TodayPage);
    expect(text()).toContain('fit.today.setupTitle');
    expect(text()).toContain('fit.today.emptyTitle');
  });

  it('renders a day past its carb limit: the stop alert and the meal', () => {
    localStorage.setItem(dbKey('profile'), JSON.stringify(PROFILE));
    localStorage.setItem(dbKey('meals'), JSON.stringify([RICE_MEAL]));
    setUp();
    const { text } = render(TodayPage);
    expect(text()).toContain('fit.alerts.over');
    expect(text()).toContain('أرز أبيض مطبوخ');
    expect(text()).not.toContain('fit.today.setupTitle');
  });
});

describe('the meal form', () => {
  it('renders a new meal', () => {
    setUp(dialog({ date: TODAY }));
    expect(render(MealFormModal).text()).toContain('fit.meal.add');
  });

  it('renders an existing meal, with what it does to the day', () => {
    localStorage.setItem(dbKey('profile'), JSON.stringify(PROFILE));
    localStorage.setItem(dbKey('meals'), JSON.stringify([RICE_MEAL]));
    setUp(dialog({ date: TODAY, mealId: RICE_MEAL.id }));
    const { text } = render(MealFormModal);
    expect(text()).toContain('fit.meal.edit');
    expect(text()).toContain('أرز أبيض مطبوخ');
    expect(text()).toContain('fit.meal.impact.over');
  });
});

describe('estimating with AI', () => {
  it('offers the estimate on a hand-typed line, key or not', () => {
    setUp(dialog({ date: TODAY }));
    const { fixture, text } = render(MealFormModal);
    click(fixture.nativeElement, 'fit.meal.addByHand');
    fixture.detectChanges();
    expect(text()).toContain('fit.ai.estimate');
  });

  it('asks for the key right in the food form when there is none', () => {
    setUp(dialog({ value: 'new' }));
    const { fixture, text } = render(FoodFormModal);
    (fixture.componentInstance as unknown as { form: { controls: { name: { setValue(v: string): void } } } }).form.controls.name.setValue('كشري');
    fixture.detectChanges();
    click(fixture.nativeElement, 'fit.ai.estimate');
    fixture.detectChanges();
    expect(text()).toContain('fit.ai.needKey');
  });

  it('shows the saved key on the profile', () => {
    localStorage.setItem(dbKey('aiKey'), JSON.stringify('KEY-1234'));
    setUp();
    expect(render(ProfilePage).text()).toContain('fit.ai.keyStatus');
  });
});

describe('the day tabs', () => {
  it('shows the three tabs on Today', () => {
    setUp();
    const { text } = render(TodayPage);
    expect(text()).toContain('fit.tabs.meals');
    expect(text()).toContain('fit.tabs.exercises');
    expect(text()).toContain('fit.tabs.body');
  });

  it('renders a logged exercise with last time', () => {
    const log = (id: string, date: string, sets: unknown[]) => ({
      id, date, exerciseId: '0025', name: 'barbell bench press', target: 'pectorals', equipment: 'barbell',
      sets, createdAt: date + 'T10:00:00.000Z', updatedAt: '',
    });
    localStorage.setItem(dbKey('exerciseLogs'), JSON.stringify([
      log('old', '2026-09-20', [{ weight: 60, reps: 12 }]),
      log('now', TODAY, [{ weight: 65, reps: 10 }]),
    ]));
    setUp();
    const { text } = renderWith(DayExercises, { date: TODAY });
    expect(text()).toContain('Barbell Bench Press');
    expect(text()).toContain('fit.log.lastTime');
    expect(text()).toContain('60×12');
  });

  it('logs the reps in reserve of a set, and reads them back in "last time"', () => {
    const log = (id: string, date: string, sets: unknown[]) => ({
      id, date, exerciseId: '0025', name: 'barbell bench press', target: 'pectorals', equipment: 'barbell',
      sets, createdAt: date + 'T10:00:00.000Z', updatedAt: '',
    });
    localStorage.setItem(dbKey('exerciseLogs'), JSON.stringify([
      log('old', '2026-09-20', [{ weight: 60, reps: 12, rir: 2 }]),
      log('now', TODAY, [{ weight: 65, reps: 10 }]),
    ]));
    setUp();
    const { fixture, text } = renderWith(DayExercises, { date: TODAY });
    expect(text()).toContain('60×12 RIR 2');

    const inputs = (fixture.nativeElement as HTMLElement).querySelectorAll('article input.fit-input');
    // Weight, reps, RIR.
    expect(inputs).toHaveLength(3);
    const rir = inputs[2] as HTMLInputElement;
    rir.value = '1';
    rir.dispatchEvent(new Event('input'));
    const saved = JSON.parse(localStorage.getItem(dbKey('exerciseLogs')) ?? '[]').find((l: { id: string }) => l.id === 'now');
    expect(saved.sets).toEqual([{ weight: 65, reps: 10, rir: 1 }]);

    click(fixture.nativeElement, 'fit.log.rir');
    fixture.detectChanges();
    expect(text()).toContain('fit.log.rirHelp');
  });

  it('renders an empty exercise day', () => {
    setUp();
    expect(renderWith(DayExercises, { date: TODAY }).text()).toContain('fit.log.emptyTitle');
  });

  it('renders measurements: the weight card and the history', () => {
    const m = (id: string, date: string, weightKg: number) => ({
      id, date, weightKg, bodyFatPct: null, waistCm: 88, chestCm: null, armCm: null, hipsCm: null, thighCm: null,
      note: '', createdAt: '', updatedAt: '',
    });
    localStorage.setItem(dbKey('measurements'), JSON.stringify([m('a', '2026-09-20', 83), m('b', TODAY, 82.2)]));
    setUp();
    const { text } = renderWith(DayMeasurements, { date: TODAY });
    expect(text()).toContain('fit.body.current');
    expect(text()).toContain('82.2');
    expect(text()).toContain('fit.body.history');
  });

  it('picks exercises for a day', () => {
    setUp(dialog({ date: TODAY }));
    TestBed.inject(ExerciseCatalog).useData(EXERCISES);
    const { fixture, text } = render(ExercisePickerModal);
    click(fixture.nativeElement, 'Barbell Bench Press');
    fixture.detectChanges();
    expect(text()).toContain('fit.log.addedCount');
    expect(JSON.parse(localStorage.getItem(dbKey('exerciseLogs')) ?? '[]')).toHaveLength(1);
  });

  it('un-picks an exercise on a second tap — only the one it added', () => {
    // Bench press already logged today, before the picker was opened.
    const earlier = {
      id: 'earlier', date: TODAY, exerciseId: '0025', name: 'barbell bench press', target: 'pectorals', equipment: 'barbell',
      sets: [{ weight: 60, reps: 10 }], createdAt: TODAY + 'T08:00:00.000Z', updatedAt: '',
    };
    localStorage.setItem(dbKey('exerciseLogs'), JSON.stringify([earlier]));
    setUp(dialog({ date: TODAY }));
    TestBed.inject(ExerciseCatalog).useData(EXERCISES);
    const { fixture, text } = render(ExercisePickerModal);
    const logs = () => JSON.parse(localStorage.getItem(dbKey('exerciseLogs')) ?? '[]') as { id: string }[];

    click(fixture.nativeElement, 'Barbell Bench Press');
    fixture.detectChanges();
    expect(logs()).toHaveLength(2);
    expect(fixture.nativeElement.querySelector('button[aria-pressed="true"]')).not.toBeNull();

    click(fixture.nativeElement, 'Barbell Bench Press');
    fixture.detectChanges();
    expect(logs().map((log) => log.id)).toEqual(['earlier']);
    expect(text()).not.toContain('fit.log.addedCount');
    expect(fixture.nativeElement.querySelector('button[aria-pressed="true"]')).toBeNull();
  });

  it('lists the exercises used most first, and keeps the order while picking', () => {
    // The library lists bench press before squat; squat has been done twice.
    const squat = (id: string, date: string) => ({
      id, date, exerciseId: '0043', name: 'barbell full squat', target: 'glutes', equipment: 'barbell',
      sets: [{ weight: 80, reps: 10 }], createdAt: date + 'T08:00:00.000Z', updatedAt: '',
    });
    localStorage.setItem(dbKey('exerciseLogs'), JSON.stringify([squat('s1', '2026-09-20'), squat('s2', '2026-09-24')]));
    setUp(dialog({ date: TODAY }));
    TestBed.inject(ExerciseCatalog).useData(EXERCISES);
    const { fixture } = render(ExercisePickerModal);
    const rows = () =>
      [...(fixture.nativeElement as HTMLElement).querySelectorAll('ul > li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim() ?? '');

    expect(rows()[0]).toBe('fit.log.mostUsed');
    expect(rows()[1]).toContain('Barbell Full Squat');
    expect(rows()[1]).toContain('2');
    expect(rows()[2]).toBe('fit.log.allExercises');
    expect(rows()[3]).toContain('Barbell Bench Press');

    // Picking bench press logs it — it does not jump up the list under the finger.
    click(fixture.nativeElement, 'Barbell Bench Press');
    fixture.detectChanges();
    expect(rows()[3]).toContain('Barbell Bench Press');
  });
});

describe('foods', () => {
  it('renders the food list', () => {
    setUp();
    expect(render(FoodsPage).text()).toContain('دجاج مطبوخ');
  });

  it('renders the new-food form', () => {
    setUp(dialog({ value: 'new' }));
    expect(render(FoodFormModal).text()).toContain('fit.foods.add');
  });

  it('renders an existing food in the form', () => {
    localStorage.setItem(
      dbKey('foods'),
      JSON.stringify([
        { id: 'mine', name: { ar: 'بار', en: 'Bar' }, unit: 'piece', per: 1, values: { calories: 200, protein: 20, carbs: 22, fat: 6 }, custom: true },
      ]),
    );
    setUp(dialog({ value: 'mine' }));
    expect(render(FoodFormModal).text()).toContain('fit.foods.edit');
  });
});

describe('the exercise library', () => {
  it('renders the list once loaded', () => {
    setUp();
    TestBed.inject(ExerciseCatalog).useData(EXERCISES);
    const { fixture } = render(ExercisesPage);
    // One link per exercise — the header link to the weekly plan is not one of them.
    expect(fixture.nativeElement.querySelectorAll('a[href^="/exercises/"]:not([href="/exercises/plan"])')).toHaveLength(2);
  });

  it('renders a placeholder while loading', () => {
    setUp();
    const { fixture } = render(ExercisesPage);
    expect(fixture.nativeElement.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('renders a retry when the library cannot be loaded', async () => {
    setUp();
    const { fixture, text } = render(ExercisesPage);
    TestBed.inject(HttpTestingController).expectOne(EXERCISES_URL).flush('', { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(text()).toContain('fit.exercises.loadFailed');
  });

  it('renders one exercise, with its steps', () => {
    setUp([route('0025')]);
    TestBed.inject(ExerciseCatalog).useData(EXERCISES);
    const { text } = render(ExerciseDetailPage);
    expect(text()).toContain('Barbell Bench Press');
    expect(text()).toContain('Press the bar up.');
    expect(text()).toContain('fit.log.addToToday');
  });

  it('renders an unknown exercise as not found', () => {
    setUp([route('nope')]);
    TestBed.inject(ExerciseCatalog).useData(EXERCISES);
    expect(render(ExerciseDetailPage).text()).toContain('fit.exercises.notFound');
  });
});

describe('the profile', () => {
  it('renders empty, asking for the body figures', () => {
    setUp();
    expect(render(ProfilePage).text()).toContain('fit.profile.needBody');
  });

  it('renders a filled profile with its targets', () => {
    localStorage.setItem(dbKey('profile'), JSON.stringify({ ...PROFILE, carbsOverride: null }));
    setUp();
    const { text } = render(ProfilePage);
    expect(text()).toContain('3,030');
    expect(text()).not.toContain('fit.profile.needBody');
  });

  it('offers exporting and importing the data', () => {
    setUp();
    const { fixture, text } = render(ProfilePage);
    expect(text()).toContain('fit.backup.export');
    expect(text()).toContain('fit.backup.import');
    expect((fixture.nativeElement as HTMLElement).querySelector('input[type="file"]')).not.toBeNull();
  });
});

describe('restoring a backup', () => {
  const backup = () =>
    readBackup(
      JSON.stringify({
        format: 'fitness-backup',
        version: 1,
        exportedAt: '2026-10-01T09:00:00.000Z',
        profile: PROFILE,
        collections: { meals: [RICE_MEAL], exerciseLogs: [], measurements: [], dayLogs: [], plan: [], foods: [] },
      }),
    ) as ReadBackup;

  it('shows what the file holds, and brings it in', () => {
    setUp(dialog(backup()));
    const { fixture, text } = render(RestoreModal);
    expect(text()).toContain('fit.backup.collections.meals');
    expect(text()).not.toContain('fit.backup.collections.foods');
    expect(text()).toContain('fit.backup.withProfile');

    click(fixture.nativeElement, 'fit.backup.restore');
    expect(JSON.parse(localStorage.getItem(dbKey('meals')) ?? '[]')).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(dbKey('profile')) ?? 'null')?.name).toBe('Ahmed');
  });

  it('says when a file holds nothing to bring in', () => {
    setUp(dialog({ ...backup(), profile: null, rows: { ...backup().rows, meals: [] } }));
    const { fixture, text } = render(RestoreModal);
    expect(text()).toContain('fit.backup.nothing');
    const restore = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent?.includes('fit.backup.restore'));
    expect(restore?.disabled).toBe(true);
  });
});

describe('the report', () => {
  const meal = (daysAgo: number, grams: number): Meal => ({
    ...RICE_MEAL,
    id: `meal-${daysAgo}`,
    date: addDays(TODAY, -daysAgo),
    items: [{ ...RICE_MEAL.items[0], quantity: grams }],
  });
  const weighIn = (daysAgo: number, weightKg: number) => ({
    id: `m-${daysAgo}`,
    date: addDays(TODAY, -daysAgo),
    weightKg,
    bodyFatPct: null,
    waistCm: null,
    chestCm: null,
    armCm: null,
    hipsCm: null,
    thighCm: null,
    note: '',
    createdAt: '',
    updatedAt: '',
  });
  const seed = () => {
    localStorage.setItem(dbKey('profile'), JSON.stringify(PROFILE));
    // Three logged days with a gap: 250 g (70 g carbs, within), 500 g (140 g, over), 300 g.
    localStorage.setItem(dbKey('meals'), JSON.stringify([meal(5, 250), meal(4, 500), meal(0, 300)]));
    localStorage.setItem(dbKey('measurements'), JSON.stringify([weighIn(6, 83), weighIn(1, 82.4)]));
    localStorage.setItem(
      dbKey('exerciseLogs'),
      JSON.stringify([
        {
          id: 'log-1',
          date: addDays(TODAY, -2),
          exerciseId: '0025',
          name: 'barbell bench press',
          target: 'pectorals',
          equipment: 'barbell',
          sets: [{ weight: 60, reps: 10 }],
          createdAt: '',
          updatedAt: '',
        },
      ]),
    );
  };
  const rangeRoute = (range: string) => ({
    provide: ActivatedRoute,
    useValue: { queryParamMap: of(convertToParamMap({ range })), paramMap: of(convertToParamMap({})) },
  });

  it('renders a fresh install: the four empty charts, no rings', () => {
    setUp();
    const { fixture, text } = render(ReportPage);
    expect(text()).toContain('fit.report.ranges.sixMonths');
    expect(text()).toContain('fit.report.empty.meals');
    expect(text()).toContain('fit.report.empty.weight');
    expect(text()).toContain('fit.report.empty.training');
    expect(text()).not.toContain('fit.report.adherence.title');
    expect(fixture.nativeElement.querySelectorAll('app-line-chart')).toHaveLength(0);
  });

  it('renders a logged week: four charts, the rings and the headlines', () => {
    seed();
    setUp();
    const { fixture, text } = render(ReportPage);
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('app-line-chart')).toHaveLength(4);
    expect(root.querySelectorAll('[role="slider"]')).toHaveLength(4);
    expect(text()).toContain('fit.report.adherence.title');
    expect(text()).toContain('fit.report.stats.weightRange');
    expect(text()).not.toContain('fit.report.empty.meals');
    // Seven daily points, the week selected.
    expect(root.querySelector('[role="slider"]')?.getAttribute('aria-valuemax')).toBe('6');
    expect(root.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('fit.report.ranges.week');
  });

  it('draws six months week by week', () => {
    seed();
    setUp([rangeRoute('sixMonths')]);
    const { fixture, text } = render(ReportPage);
    const slider = (fixture.nativeElement as HTMLElement).querySelector('[role="slider"]');
    expect(Number(slider?.getAttribute('aria-valuemax'))).toBeGreaterThanOrEqual(25);
    expect(text()).toContain('fit.report.perWeek');
    expect(text()).toContain('fit.report.weekOf');
  });

  it('shows one macro against its target when it is picked', () => {
    seed();
    setUp();
    const { fixture, text } = render(ReportPage);
    expect(text()).not.toContain('fit.report.goal');
    click(fixture.nativeElement, 'fit.report.macros.protein');
    fixture.detectChanges();
    expect(text()).toContain('fit.report.goal');
  });
});

describe('the line chart', () => {
  const labels = ['a', 'b', 'c', 'd', 'e'].map((d) => ({ short: d, long: `day ${d}` }));
  const series = [{ key: 'carbs', label: 'Carbs', tone: 'secondary', values: [80, 130, null, 90, 120] }];

  it('opens on the newest point, marks the days over a limit and bridges a gap', () => {
    setUp();
    const { fixture, text } = renderWith(LineChart, { series, labels, target: { value: 100, label: 'Limit', kind: 'limit' }, unit: 'g' });
    const root = fixture.nativeElement as HTMLElement;
    expect(text()).toContain('120');
    expect(text()).toContain('day e');
    expect(text()).toContain('fit.report.chart.overLimit');
    expect(text()).toContain('Limit 100');
    // 130 and 120 are past the limit: the larger dots.
    expect(root.querySelectorAll('span.size-3')).toHaveLength(2);
    expect(root.querySelector('path[stroke-dasharray="1 6"]')).not.toBeNull();
  });

  it('moves along the line with the arrow keys', () => {
    setUp();
    const { fixture, text } = renderWith(LineChart, { series, labels, unit: 'g' });
    const slider = (fixture.nativeElement as HTMLElement).querySelector('[role="slider"]') as HTMLElement;
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    fixture.detectChanges();
    expect(slider.getAttribute('aria-valuenow')).toBe('3');
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    fixture.detectChanges();
    // The gap reads as nothing logged, not as zero.
    expect(text()).toContain('fit.report.chart.noLog');
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
    fixture.detectChanges();
    expect(text()).toContain('day a');
  });
});

describe('water and the walk', () => {
  const waterButtons = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('button[aria-label="fit.water.add"]')];
  const dayLogs = () => JSON.parse(localStorage.getItem(dbKey('dayLogs')) ?? '[]');

  it('puts water on the Today chart, asking for a weight when there is no target', () => {
    setUp();
    const { text } = render(TodayPage);
    expect(text()).toContain('fit.water.title');
    expect(text()).toContain('fit.water.noTarget');
  });

  it('logs a glass from the chart and moves the bar', () => {
    localStorage.setItem(dbKey('profile'), JSON.stringify(PROFILE));
    setUp();
    const { fixture, text } = render(TodayPage);
    const root = fixture.nativeElement as HTMLElement;
    expect(text()).toContain('fit.status.short');

    const [glass, bottle] = waterButtons(root);
    glass.click();
    bottle.click();
    fixture.detectChanges();

    expect(dayLogs()).toMatchObject([{ date: TODAY, waterMl: 750 }]);
    // 82 kg → a 2.9 L target, a quarter of it drunk.
    const bar = root.querySelector('[role="progressbar"][aria-valuemax="2900"]');
    expect(bar?.getAttribute('aria-valuenow')).toBe('750');
  });

  it('reads "met" once the target is drunk', () => {
    localStorage.setItem(dbKey('profile'), JSON.stringify({ ...PROFILE, waterOverride: 2 }));
    localStorage.setItem(dbKey('dayLogs'), JSON.stringify([{ id: 'd', date: TODAY, waterMl: 2250, walkKm: null, walkMinutes: null, createdAt: '', updatedAt: '' }]));
    setUp();
    expect(render(TodayPage).text()).toContain('fit.status.met');
  });

  it('has the walk on an exercise day, empty or not', () => {
    setUp();
    const { text } = renderWith(DayExercises, { date: TODAY });
    expect(text()).toContain('fit.walk.title');
    expect(text()).toContain('fit.walk.hint');
    expect(text()).toContain('fit.log.emptyTitle');
  });

  it('saves the walk as it is typed and shows the speed once both are in', () => {
    setUp();
    const { fixture, text } = renderWith(DayExercises, { date: TODAY });
    const [km, minutes] = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('label input')];
    km.value = '4.5';
    km.dispatchEvent(new Event('input'));
    minutes.value = '50';
    minutes.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(dayLogs()).toMatchObject([{ date: TODAY, walkKm: 4.5, walkMinutes: 50, waterMl: 0 }]);
    expect(text()).toContain('fit.walk.speed');
  });

  it('shows the water target on the profile with only a weight', () => {
    localStorage.setItem(dbKey('profile'), JSON.stringify({ ...PROFILE, age: null }));
    setUp();
    const { text } = render(ProfilePage);
    // The calorie targets need the age; water does not.
    expect(text()).toContain('fit.profile.needBody');
    expect(text()).toContain('fit.profile.waterRule');
    expect(text()).toContain('2.9');
  });
});

describe('an exercise card', () => {
  const bench = (id: string, date: string, weight: number, image?: string) => ({
    id, date, exerciseId: '0025', name: 'barbell bench press', target: 'pectorals', equipment: 'barbell',
    ...(image ? { image } : {}),
    sets: [{ weight, reps: 8 }], createdAt: date + 'T10:00:00.000Z', updatedAt: '',
  });
  const storedLogs = () => JSON.parse(localStorage.getItem(dbKey('exerciseLogs')) ?? '[]') as { id: string; image?: string }[];

  it('shows the picture, a link to the details and the progress so far', () => {
    localStorage.setItem(dbKey('exerciseLogs'), JSON.stringify([
      bench('old', addDays(TODAY, -7), 60, 'images/0025.jpg'),
      bench('now', TODAY, 67.5, 'images/0025.jpg'),
    ]));
    setUp();
    const { fixture, text } = renderWith(DayExercises, { date: TODAY });
    const root = fixture.nativeElement as HTMLElement;

    expect(root.querySelector('article img')?.getAttribute('src')).toBe('exercises/images/0025.jpg');
    expect(root.querySelector('a[aria-label="fit.log.details"]')?.getAttribute('href')).toBe('/exercises/0025');
    expect(text()).toContain('fit.progress.weight');
    expect(text()).toContain('fit.progress.up');
    // The chart is drawn, over the two days.
    expect(root.querySelector('article [role="slider"]')).not.toBeNull();
    expect(text()).toContain('67.5');
  });

  it('says the chart comes later on the first day of an exercise', () => {
    localStorage.setItem(dbKey('exerciseLogs'), JSON.stringify([bench('now', TODAY, 60, 'images/0025.jpg')]));
    setUp();
    const { fixture, text } = renderWith(DayExercises, { date: TODAY });
    expect(text()).toContain('fit.progress.first');
    expect((fixture.nativeElement as HTMLElement).querySelector('article [role="slider"]')).toBeNull();
  });

  it('fills in the picture of an older log from the library, once', () => {
    localStorage.setItem(dbKey('exerciseLogs'), JSON.stringify([bench('now', TODAY, 60)]));
    setUp();
    TestBed.inject(ExerciseCatalog).useData(EXERCISES);
    const { fixture } = renderWith(DayExercises, { date: TODAY });
    fixture.detectChanges();
    expect(storedLogs()[0].image).toBe('images/0025.jpg');
    expect((fixture.nativeElement as HTMLElement).querySelector('article img')?.getAttribute('src')).toBe('exercises/images/0025.jpg');
  });

  it('copies the picture onto a new log, so the day never needs the library', () => {
    setUp(dialog({ date: TODAY }));
    TestBed.inject(ExerciseCatalog).useData(EXERCISES);
    const { fixture } = render(ExercisePickerModal);
    click(fixture.nativeElement, 'Barbell Full Squat');
    expect(storedLogs()[0].image).toBe('images/0043.jpg');
  });
});
