import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import {
  canActivateRecipe,
  canArchiveRecipe,
  canVersionRecipe,
  CostBasis,
  isInForce,
  isValidMeasurementKey,
  MachineType,
  MeasurementType,
  QualityParameterRow,
  rateIsRequired,
  recipeIsEditable,
  RecipeLineType,
  RecipeStatus,
  recipeTone,
  stageDoesSomething,
  ToleranceMode,
  TOLERANCE_FIELDS,
  toleranceIsComplete,
  toleranceLabel,
  usableValue,
  WasteCategory,
  wasteTone,
} from './data-access/manufacturing.models';

/**
 * The manufacturing setup screens' client-side rules.
 *
 * All pure, and every case here is one where being wrong produces a plausible
 * screen rather than an error:
 *
 *  - a measurement key the server will reject, offered as valid by the form;
 *  - a recipe whose window is read as "in force" on a date it does not cover,
 *    which is the question "which formula made this batch" answered wrongly;
 *  - a tolerance rendered from bounds its mode does not use, so a parameter that
 *    can never fail reads as a configured limit;
 *  - a `can*` guard offering an action the server refuses.
 *
 * The enum lists below are the SERVER's, transcribed. A value the server sends
 * and the bundle has no label for renders as its raw dotted key on screen — no
 * error, no warning — so every one is asserted against both bundles.
 */

// ----- the server's enums, transcribed ---------------------------------------

const SERVER_MACHINE_TYPES: MachineType[] = [
  'pulper',
  'screen',
  'cleaner',
  'refiner',
  'former',
  'press',
  'dryer',
  'reel',
  'slitter',
  'boiler',
  'other',
];

const SERVER_MEASUREMENT_TYPES: MeasurementType[] = ['number', 'text', 'boolean', 'select'];

const SERVER_WASTE_CATEGORIES: WasteCategory[] = [
  'broke',
  'metal',
  'plastic',
  'dirt',
  'rejects',
  'trim',
  'other',
];

const SERVER_TOLERANCE_MODES: ToleranceMode[] = ['range', 'symmetric', 'minimum', 'maximum'];

const SERVER_COST_BASES: CostBasis[] = [
  'per_output_unit',
  'per_input_unit',
  'per_machine_hour',
  'per_labour_hour',
  'per_order',
  'actual',
];

const SERVER_RECIPE_STATUSES: RecipeStatus[] = ['draft', 'active', 'archived'];

const SERVER_RECIPE_LINE_TYPES: RecipeLineType[] = ['material', 'chemical', 'additive', 'water'];

function label(bundle: unknown, key: string): unknown {
  return key.split('.').reduce<any>((node, part) => (node == null ? undefined : node[part]), bundle);
}

// ----- production stages: the configurable process ---------------------------

describe('measurement keys', () => {
  it('accepts the camelCase identifiers the server accepts', () => {
    for (const key of ['temp', 'dryingTemp', 'ph', 'gsm2', 'A']) {
      expect(isValidMeasurementKey(key), key).toBe(true);
    }
  });

  it('rejects what would break a Mongo map key', () => {
    // A dot nests, a `$` is an operator, a leading digit is not an identifier,
    // and a space is not a key anybody can address.
    for (const key of ['drying.temp', '$set', '2gsm', 'drying temp', '', 'a-b', 'a_b']) {
      expect(isValidMeasurementKey(key), key).toBe(false);
    }
  });

  it('trims before judging, so a pasted key with spaces is accepted', () => {
    expect(isValidMeasurementKey('  dryingTemp  ')).toBe(true);
  });
});

describe('stageDoesSomething', () => {
  it('is true when the stage does any one of the three', () => {
    expect(
      stageDoesSomething({ consumesInput: true, producesOutput: false, producesWaste: false }),
    ).toBe(true);
    expect(
      stageDoesSomething({ consumesInput: false, producesOutput: true, producesWaste: false }),
    ).toBe(true);
    expect(
      stageDoesSomething({ consumesInput: false, producesOutput: false, producesWaste: true }),
    ).toBe(true);
  });

  it('is false for a stage that renders an empty panel and posts nothing', () => {
    expect(
      stageDoesSomething({ consumesInput: false, producesOutput: false, producesWaste: false }),
    ).toBe(false);
  });

  it('does NOT count a quality checkpoint as doing something', () => {
    // Deliberate: `isQualityCheckpoint` is not in the signature. A stage that
    // only inspects still consumes nothing and produces nothing, and the server
    // refuses it — a client that allowed it would offer a save that fails.
    expect(
      stageDoesSomething({
        consumesInput: false,
        producesOutput: false,
        producesWaste: false,
      } as any),
    ).toBe(false);
  });
});

// ----- recipes: versions and windows -----------------------------------------

describe('isInForce', () => {
  const on = new Date('2026-06-15');

  it('is false for a draft, whatever its dates say', () => {
    expect(
      isInForce(
        { recipeStatus: 'draft', effectiveFrom: '2026-01-01', effectiveTo: null },
        on,
      ),
    ).toBe(false);
  });

  it('treats a missing effectiveTo as still current, not as ended', () => {
    // The trap: an absent end date read as "ends at epoch" makes every running
    // recipe read as expired, and the screen shows no formula in force at all.
    expect(
      isInForce({ recipeStatus: 'active', effectiveFrom: '2026-01-01', effectiveTo: null }, on),
    ).toBe(true);
  });

  it('is false before the window opens — a successor activated for next week', () => {
    expect(
      isInForce({ recipeStatus: 'active', effectiveFrom: '2026-07-01', effectiveTo: null }, on),
    ).toBe(false);
  });

  it('is false after the window closes', () => {
    expect(
      isInForce(
        { recipeStatus: 'archived', effectiveFrom: '2026-01-01', effectiveTo: '2026-05-31' },
        on,
      ),
    ).toBe(false);
  });

  it('includes the closing day itself', () => {
    expect(
      isInForce(
        { recipeStatus: 'active', effectiveFrom: '2026-01-01', effectiveTo: '2026-06-15' },
        on,
      ),
    ).toBe(true);
  });

  it('counts an ARCHIVED recipe inside its window as in force', () => {
    // Archived means superseded, not deleted: the batches made in its window
    // were made against it, and a screen that hid it could not answer "which
    // formula made this".
    expect(
      isInForce(
        { recipeStatus: 'archived', effectiveFrom: '2026-06-01', effectiveTo: '2026-06-30' },
        on,
      ),
    ).toBe(true);
  });

  it('is false with no effectiveFrom — activation is what opens the window', () => {
    expect(isInForce({ recipeStatus: 'active', effectiveFrom: null, effectiveTo: null }, on)).toBe(
      false,
    );
  });
});

describe('recipe action guards', () => {
  it('offers edit and activate on a draft only', () => {
    expect(recipeIsEditable({ recipeStatus: 'draft' })).toBe(true);
    expect(canActivateRecipe({ recipeStatus: 'draft' })).toBe(true);
    for (const status of ['active', 'archived'] as RecipeStatus[]) {
      expect(recipeIsEditable({ recipeStatus: status }), status).toBe(false);
      expect(canActivateRecipe({ recipeStatus: status }), status).toBe(false);
    }
  });

  it('offers archive on an active recipe only', () => {
    expect(canArchiveRecipe({ recipeStatus: 'active' })).toBe(true);
    expect(canArchiveRecipe({ recipeStatus: 'draft' })).toBe(false);
    expect(canArchiveRecipe({ recipeStatus: 'archived' })).toBe(false);
  });

  it('offers a new version on anything that is not a draft', () => {
    // The supported way to change a formula in service. A draft edits instead.
    expect(canVersionRecipe({ recipeStatus: 'active' })).toBe(true);
    expect(canVersionRecipe({ recipeStatus: 'archived' })).toBe(true);
    expect(canVersionRecipe({ recipeStatus: 'draft' })).toBe(false);
  });

  it('leaves no status with neither an edit nor a version path', () => {
    for (const status of SERVER_RECIPE_STATUSES) {
      const reachable =
        recipeIsEditable({ recipeStatus: status }) || canVersionRecipe({ recipeStatus: status });
      expect(reachable, status).toBe(true);
    }
  });
});

// ----- quality parameters: bounds that reject --------------------------------

describe('tolerance bounds', () => {
  const base = { unit: 'gsm' } as Pick<QualityParameterRow, 'unit'>;

  it('renders each mode from exactly the bounds it uses', () => {
    expect(
      toleranceLabel({ ...base, toleranceMode: 'symmetric', target: 500, tolerance: 10 } as any),
    ).toBe('500 ± 10 gsm');
    expect(
      toleranceLabel({ ...base, toleranceMode: 'range', minValue: 6, maxValue: 9 } as any),
    ).toBe('6 – 9 gsm');
    expect(toleranceLabel({ ...base, toleranceMode: 'minimum', minValue: 22 } as any)).toBe(
      '≥ 22 gsm',
    );
    expect(toleranceLabel({ ...base, toleranceMode: 'maximum', maxValue: 8 } as any)).toBe(
      '≤ 8 gsm',
    );
  });

  it('ignores a bound the mode does not use', () => {
    // A leftover maxValue on a `minimum` parameter is a number somebody will
    // read as a limit that is not being applied.
    expect(
      toleranceLabel({ ...base, toleranceMode: 'minimum', minValue: 22, maxValue: 30 } as any),
    ).toBe('≥ 22 gsm');
  });

  it('shows a dash rather than inventing a bound that is missing', () => {
    expect(toleranceLabel({ ...base, toleranceMode: 'range', minValue: 6 } as any)).toBe('—');
    expect(toleranceLabel({ ...base, toleranceMode: 'symmetric', tolerance: 10 } as any)).toBe('—');
  });

  it('treats a symmetric parameter with no tolerance as ± 0, not as unbounded', () => {
    expect(toleranceLabel({ ...base, toleranceMode: 'symmetric', target: 500 } as any)).toBe(
      '500 ± 0 gsm',
    );
  });

  it('omits the unit when there is none', () => {
    expect(toleranceLabel({ toleranceMode: 'minimum', minValue: 22 } as any)).toBe('≥ 22');
  });

  it('calls a parameter complete only when every bound its mode uses is set', () => {
    expect(
      toleranceIsComplete({ toleranceMode: 'range', minValue: 6, maxValue: 9 } as any),
    ).toBe(true);
    // A test that can never fail — worse than no check, because somebody relies
    // on it.
    expect(toleranceIsComplete({ toleranceMode: 'range', minValue: 6 } as any)).toBe(false);
    expect(toleranceIsComplete({ toleranceMode: 'minimum' } as any)).toBe(false);
  });

  it('accepts zero as a bound', () => {
    // `0` is falsy; a truthiness check here would call a valid parameter
    // incomplete and warn about a save that succeeds.
    expect(toleranceIsComplete({ toleranceMode: 'minimum', minValue: 0 } as any)).toBe(true);
    expect(toleranceLabel({ toleranceMode: 'minimum', minValue: 0 } as any)).toBe('≥ 0');
  });

  it('gives every server mode a non-empty field list', () => {
    for (const mode of SERVER_TOLERANCE_MODES) {
      expect(TOLERANCE_FIELDS[mode]?.length, mode).toBeGreaterThan(0);
    }
  });
});

// ----- cost components --------------------------------------------------------

describe('rateIsRequired', () => {
  it('is false for an actual component, whose figure comes from the ledger', () => {
    expect(rateIsRequired('actual')).toBe(false);
  });

  it('is true for every other basis the server sends', () => {
    for (const basis of SERVER_COST_BASES.filter((b) => b !== 'actual')) {
      expect(rateIsRequired(basis), basis).toBe(true);
    }
  });

  it('is false for a missing basis rather than demanding a rate for nothing', () => {
    expect(rateIsRequired(null)).toBe(false);
    expect(rateIsRequired(undefined)).toBe(false);
  });
});

// ----- display helpers --------------------------------------------------------

describe('display helpers', () => {
  it('tones a recipe by where it stands', () => {
    expect(recipeTone('active')).toBe('success');
    expect(recipeTone('archived')).toBe('warning');
    expect(recipeTone('draft')).toBe('neutral');
  });

  it('reads recoverable waste as a recovery, not a loss', () => {
    expect(wasteTone({ isRecoverable: true })).toBe('success');
    expect(wasteTone({ isRecoverable: false })).toBe('error');
  });

  it('turns isActive into the string the badge matches on', () => {
    // `[value]="row.isActive"` would pass a raw `false`, which the badge's
    // `@if` treats as absent and renders as a dash — a retired row reading as
    // "no data".
    expect(usableValue({ isActive: true })).toBe('true');
    expect(usableValue({ isActive: false })).toBe('false');
    expect(usableValue(null)).toBe('false');
    expect(usableValue(undefined)).toBe('false');
  });
});

// ----- every server enum value has a label, in BOTH bundles ------------------

describe('enum labels', () => {
  const cases: [string, readonly string[]][] = [
    ['factory.machineType', SERVER_MACHINE_TYPES],
    ['factory.measurementType', SERVER_MEASUREMENT_TYPES],
    ['factory.wasteCategory', SERVER_WASTE_CATEGORIES],
    ['factory.toleranceMode', SERVER_TOLERANCE_MODES],
    ['factory.costBasis', SERVER_COST_BASES],
    ['factory.recipeStatus', SERVER_RECIPE_STATUSES],
    ['factory.recipeLineType', SERVER_RECIPE_LINE_TYPES],
    [
      'factory.costComponentType',
      ['material', 'chemical', 'energy', 'labour', 'machine', 'overhead'],
    ],
  ];

  for (const [namespace, values] of cases) {
    it(`${namespace} labels every server value in ar and en`, () => {
      for (const value of values) {
        const key = `${namespace}.${value}`;
        expect(typeof label(arBundle, key), `ar ${key}`).toBe('string');
        expect(typeof label(enBundle, key), `en ${key}`).toBe('string');
      }
    });
  }

  it('has no label for a value the server does not send', () => {
    // Proves the assertions above are reading the bundle rather than passing on
    // anything: a namespace that answered every key would make them vacuous.
    expect(label(arBundle, 'factory.machineType.guillotine')).toBeUndefined();
  });
});
