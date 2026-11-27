import { describe, expect, it } from 'vitest';

import {
  AntibioticPanel,
  CultureDraft,
  MicroAntibiotic,
  blankIsolate,
  cultureDraft,
  culturePayload,
  cultureProblem,
  panelLines,
  CultureRow,
  cultureClock,
  draftFromLog,
} from './microbiology.models';

const DRUGS: MicroAntibiotic[] = [
  { code: 'NIT', name: 'Nitrofurantoin' },
  { code: 'CIP', name: 'Ciprofloxacin' },
  { code: 'AMP', name: 'Ampicillin' },
];
const URINE: AntibioticPanel = { code: 'GN-URINE', name: 'Gram-negative — urine', antibiotics: ['NIT', 'CIP'] };

describe('a panel’s lines', () => {
  it('lists the panel’s antibiotics in its order, unanswered', () => {
    expect(panelLines(URINE, DRUGS)).toEqual([
      { code: 'NIT', name: 'Nitrofurantoin', result: '', mic: '' },
      { code: 'CIP', name: 'Ciprofloxacin', result: '', mic: '' },
    ]);
  });

  it('keeps every answer already given — in the panel, or after it', () => {
    const kept = [
      { code: 'CIP', name: 'Ciprofloxacin', result: 'R' as const, mic: '>4' },
      { code: 'AMP', name: 'Ampicillin', result: 'S' as const, mic: '' },
      { code: 'X', name: 'Unanswered', result: '' as const, mic: '' },
    ];
    expect(panelLines(URINE, DRUGS, kept).map((line) => `${line.name}:${line.result}`)).toEqual([
      'Nitrofurantoin:',
      'Ciprofloxacin:R',
      'Ampicillin:S', // not in the panel, but answered — kept
    ]);
  });
});

describe('what the culture form sends', () => {
  const growth = (over: Partial<CultureDraft> = {}): CultureDraft => ({
    growth: 'growth',
    isolates: [
      {
        ...blankIsolate(),
        code: 'ECOLI',
        name: 'Escherichia coli',
        count: ' >100,000 CFU/mL ',
        antibiotics: [
          { code: 'NIT', name: 'Nitrofurantoin', result: 'S', mic: '' },
          { code: 'CIP', name: 'Ciprofloxacin', result: 'R', mic: ' >4 ' },
          { code: 'AMP', name: 'Ampicillin', result: '', mic: '' },
        ],
      },
    ],
    ...over,
  });

  it('names the organism, and sends only the antibiotics that were answered', () => {
    expect(culturePayload(growth())).toEqual({
      growth: 'growth',
      isolates: [
        {
          organism: { code: 'ECOLI', name: 'Escherichia coli' },
          count: '>100,000 CFU/mL',
          antibiotics: [
            { code: 'NIT', name: 'Nitrofurantoin', result: 'S' },
            { code: 'CIP', name: 'Ciprofloxacin', result: 'R', mic: '>4' },
          ],
        },
      ],
    });
  });

  it('anything but a growth names no organism, whatever the form still holds', () => {
    expect(culturePayload(growth({ growth: 'no_growth' }))).toEqual({ growth: 'no_growth', isolates: [] });
  });

  it('says why it cannot be sent yet — and sends nothing', () => {
    expect(cultureProblem({ growth: '', isolates: [] })).toBe('growth-required');
    expect(cultureProblem({ growth: 'growth', isolates: [] })).toBe('organism-required');
    expect(cultureProblem(growth({ isolates: [{ ...blankIsolate(), custom: true }] }))).toBe('organism-name-required');
    expect(culturePayload({ growth: '', isolates: [] })).toBeNull();
    expect(cultureProblem(growth())).toBeNull();
  });

  it('an amendment starts from what was saved — a typed organism as typed', () => {
    const draft = cultureDraft({
      growth: 'growth',
      isolates: [{ organism: { name: 'Aeromonas hydrophila' }, antibiotics: [{ name: 'Ciprofloxacin', result: 'S' }] }],
    });
    expect(draft.isolates[0]).toMatchObject({ custom: true, code: '', name: 'Aeromonas hydrophila' });
    expect(draft.isolates[0].antibiotics[0]).toMatchObject({ name: 'Ciprofloxacin', result: 'S', mic: '' });
    expect(cultureDraft(null)).toEqual({ growth: '', isolates: [] });
  });
});

describe('a culture’s days', () => {
  const row = (log: { stage: string; at: string }[], turnaroundTime = 48, collectedAt = '2026-11-10T07:00:00') =>
    ({
      _id: 'i',
      status: 'in_progress',
      test: { _id: 't', name: { en: 'Urine culture' }, turnaroundTime },
      sample: { collectedAt },
      cultureLog: log,
      visit: { _id: 'v', code: 'V-1' },
    }) as unknown as CultureRow;

  it('counts from the plating, and is due its turnaround later', () => {
    const clock = cultureClock(row([{ stage: 'plated', at: '2026-11-10T09:00:00' }]), new Date('2026-11-11T10:00:00'));
    expect(clock.day).toBe(1);
    expect(clock.days).toBe(2);
    expect(clock.due?.toISOString()).toBe(new Date('2026-11-12T09:00:00').toISOString());
    expect(clock.state).toBe('on_track');
  });

  it('is due today on its last day, and late after it', () => {
    const plated = row([{ stage: 'plated', at: '2026-11-10T09:00:00' }]);
    expect(cultureClock(plated, new Date('2026-11-12T08:00:00')).state).toBe('due_today');
    expect(cultureClock(plated, new Date('2026-11-12T10:00:00')).state).toBe('overdue');
  });

  it('counts from the sample being drawn until it is plated; a blood culture of five days takes five', () => {
    const clock = cultureClock(row([], 120), new Date('2026-11-12T07:00:00'));
    expect(clock.start?.toISOString()).toBe(new Date('2026-11-10T07:00:00').toISOString());
    expect(clock.day).toBe(2);
    expect(clock.days).toBe(5);
    expect(clock.last).toBeNull();
  });

  it('the result form starts from a growth noted on the bench, with its count — and not from "nothing yet"', () => {
    expect(draftFromLog([{ stage: 'no_growth_yet', at: 'x' }])).toBeNull();
    expect(
      draftFromLog([
        { stage: 'plated', at: 'a' },
        { stage: 'growth', count: '>100,000 CFU/mL', at: 'b' },
        { stage: 'sensitivity_set', at: 'c' },
      ]),
    ).toMatchObject({ growth: 'growth', isolates: [{ count: '>100,000 CFU/mL', name: '' }] });
  });
});
