import { TestParameter } from '@lab-shared/models';

/**
 * Derived columns — MCV from HCT and RBC, HOMA-IR from glucose and insulin, the
 * eGFR from creatinine and the PATIENT. Mirrors the server's
 * `libs/shared/src/labs/parameters/formula.ts`; see `index.ts` for why.
 *
 * Numbers, + - * /, a power (^), brackets, parameter codes, the patient's AGE
 * (whole years) and sex (FEMALE / MALE: 1 or 0), and MIN(…), MAX(…) and
 * EGFR(creatinine) — CKD-EPI 2021, adults only.
 */

export type FormulaError = 'invalid' | 'missing' | 'divide-by-zero' | 'not-finite' | 'adults-only';

export interface FormulaResult {
  value?: number;
  error?: FormulaError;
  missing?: string[];
}

/** Names a formula reads off the patient, never off a column. */
export const FORMULA_PATIENT_CODES = ['AGE', 'FEMALE', 'MALE'] as const;

const FUNCTIONS = new Set(['MIN', 'MAX', 'EGFR']);
const DAYS_PER_YEAR = 365.2425;

type Token =
  | { kind: 'number'; value: number }
  | { kind: 'code'; value: string }
  | { kind: 'fn'; value: string }
  | { kind: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { kind: 'paren'; value: '(' | ')' }
  | { kind: 'comma' };

const CODE = /^[A-Za-z][A-Za-z0-9_%.-]*/;
const NUMBER = /^\d+(\.\d+)?/;

/** AGE in whole years and FEMALE / MALE as 1 or 0 — what the visit knows, nothing more. */
export function formulaPatientValues(
  context: { gender?: string | null; ageDays?: number | null } | null | undefined,
): Record<string, number | undefined> {
  const values: Record<string, number | undefined> = {};
  const days = context?.ageDays;
  if (typeof days === 'number' && Number.isFinite(days) && days >= 0) {
    values['AGE'] = Math.floor(days / DAYS_PER_YEAR);
  }
  if (context?.gender === 'female' || context?.gender === 'male') {
    values['FEMALE'] = context.gender === 'female' ? 1 : 0;
    values['MALE'] = context.gender === 'male' ? 1 : 0;
  }
  return values;
}

/** CKD-EPI 2021, creatinine in mg/dL → mL/min/1.73 m². */
function ckdEpi2021(creatinine: number, age: number, female: boolean): number {
  const kappa = female ? 0.7 : 0.9;
  const alpha = female ? -0.241 : -0.302;
  const ratio = creatinine / kappa;
  return 142 * Math.min(ratio, 1) ** alpha * Math.max(ratio, 1) ** -1.2 * 0.9938 ** age * (female ? 1.012 : 1);
}

function tokenize(formula: string): Token[] | null {
  const tokens: Token[] = [];
  let rest = String(formula ?? '').trim();
  while (rest.length) {
    const char = rest[0];
    if (char === ' ' || char === '\t' || char === '\n') {
      rest = rest.slice(1);
    } else if (char === '(' || char === ')') {
      tokens.push({ kind: 'paren', value: char });
      rest = rest.slice(1);
    } else if (char === '+' || char === '-' || char === '*' || char === '/' || char === '^') {
      tokens.push({ kind: 'op', value: char });
      rest = rest.slice(1);
    } else if (char === ',') {
      tokens.push({ kind: 'comma' });
      rest = rest.slice(1);
    } else {
      const number = NUMBER.exec(rest);
      const code = number ? null : CODE.exec(rest);
      if (number) {
        tokens.push({ kind: 'number', value: Number(number[0]) });
        rest = rest.slice(number[0].length);
      } else if (code) {
        const name = code[0].toUpperCase();
        rest = rest.slice(code[0].length);
        // A name before a bracket is a call — of a known function only.
        if (rest.trimStart().startsWith('(')) {
          if (!FUNCTIONS.has(name)) return null;
          tokens.push({ kind: 'fn', value: name });
        } else {
          tokens.push({ kind: 'code', value: name });
        }
      } else {
        return null;
      }
    }
  }
  return tokens.length ? tokens : null;
}

/**
 * Arithmetic only — never `eval`: a formula is a string a user typed, and it
 * stays data on this side too. The grammar is the server's:
 * primary → power ('^', right to left) → unary minus → * / → + -.
 */
export function evaluateFormula(
  formula: string,
  values: Record<string, number | undefined>,
  precision?: number | null,
): FormulaResult {
  const tokens = tokenize(formula);
  if (!tokens) return { error: 'invalid' };

  let at = 0;
  const missing = new Set<string>();
  let failure: FormulaError | undefined;

  const read = (code: string): number => {
    const value = values[code];
    if (value === undefined || value === null || Number.isNaN(value)) {
      missing.add(code);
      return NaN;
    }
    return value;
  };

  const call = (name: string, args: number[]): number => {
    if (name === 'MIN' || name === 'MAX') {
      if (!args.length) {
        failure ??= 'invalid';
        return NaN;
      }
      return name === 'MIN' ? Math.min(...args) : Math.max(...args);
    }
    if (args.length !== 1) {
      failure ??= 'invalid';
      return NaN;
    }
    const age = read('AGE');
    const female = read('FEMALE');
    if (Number.isNaN(args[0]) || Number.isNaN(age) || Number.isNaN(female)) return NaN;
    if (age < 18) {
      failure ??= 'adults-only';
      return NaN;
    }
    return ckdEpi2021(args[0], age, female === 1);
  };

  const closeParen = (): boolean => {
    const closing = tokens[at];
    if (!closing || closing.kind !== 'paren' || closing.value !== ')') {
      failure ??= 'invalid';
      return false;
    }
    at++;
    return true;
  };

  const primary = (): number => {
    const token = tokens[at];
    if (!token) {
      failure ??= 'invalid';
      return NaN;
    }
    if (token.kind === 'number') {
      at++;
      return token.value;
    }
    if (token.kind === 'code') {
      at++;
      return read(token.value);
    }
    if (token.kind === 'fn') {
      at++;
      const open = tokens[at];
      if (!open || open.kind !== 'paren' || open.value !== '(') {
        failure ??= 'invalid';
        return NaN;
      }
      at++;
      const args = [expression()];
      while (tokens[at]?.kind === 'comma') {
        at++;
        args.push(expression());
      }
      return closeParen() ? call(token.value, args) : NaN;
    }
    if (token.kind === 'paren' && token.value === '(') {
      at++;
      const inner = expression();
      return closeParen() ? inner : NaN;
    }
    failure ??= 'invalid';
    return NaN;
  };

  const power = (): number => {
    const base = primary();
    const token = tokens[at];
    if (token?.kind !== 'op' || token.value !== '^') return base;
    at++;
    return base ** factor();
  };

  const factor = (): number => {
    const token = tokens[at];
    if (token?.kind === 'op' && (token.value === '-' || token.value === '+')) {
      at++;
      return (token.value === '-' ? -1 : 1) * factor();
    }
    return power();
  };

  const term = (): number => {
    let left = factor();
    for (let token = tokens[at]; token?.kind === 'op' && (token.value === '*' || token.value === '/'); token = tokens[at]) {
      at++;
      const right = factor();
      if (token.value === '/') {
        if (right === 0) {
          failure ??= 'divide-by-zero';
          left = NaN;
          continue;
        }
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  };

  const expression = (): number => {
    let left = term();
    for (let token = tokens[at]; token?.kind === 'op' && (token.value === '+' || token.value === '-'); token = tokens[at]) {
      at++;
      const right = term();
      left = token.value === '+' ? left + right : left - right;
    }
    return left;
  };

  const value = expression();
  if (at !== tokens.length) failure ??= 'invalid';
  if (failure) return { error: failure, missing: [...missing] };
  if (missing.size) return { error: 'missing', missing: [...missing] };
  if (!Number.isFinite(value)) return { error: 'not-finite' };
  if (precision === undefined || precision === null) return { value };
  const scale = 10 ** precision;
  return { value: Math.round(value * scale) / scale };
}

/**
 * Every derived column of a sheet, in whatever order resolves them — one
 * derived value may feed another (MCHC after MCV). Repeated passes rather than
 * a topological sort: a sheet is a dozen columns, and the server already refuses
 * a circular formula at save time, so a cycle cannot reach this form.
 *
 * `patient` is `formulaPatientValues(sheet.context)`; AGE, FEMALE and MALE
 * always mean the patient, as on the server.
 */
export function evaluateCalculated(
  columns: TestParameter[],
  entered: Record<string, number | undefined>,
  patient: Record<string, number | undefined> = {},
): Map<string, FormulaResult> {
  const values: Record<string, number | undefined> = { ...entered };
  for (const code of FORMULA_PATIENT_CODES) values[code] = patient[code];
  const results = new Map<string, FormulaResult>();
  const pending = columns.filter((column) => column.isCalculated && column.calculation?.formula);

  for (let pass = 0; pass <= pending.length; pass++) {
    let progressed = false;
    for (const column of pending) {
      if (results.get(column.code)?.value !== undefined) continue;
      const result = evaluateFormula(
        column.calculation!.formula,
        values,
        column.calculation?.precision ?? column.decimals,
      );
      results.set(column.code, result);
      if (result.value !== undefined) {
        values[column.code] = result.value;
        progressed = true;
      }
    }
    if (!progressed) break;
  }

  return results;
}
