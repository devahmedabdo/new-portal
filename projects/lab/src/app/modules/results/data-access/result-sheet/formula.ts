import { TestParameter } from '../../../test-catalog/data-access/test-catalog.models';

/**
 * Derived columns — MCV from HCT and RBC. Mirrors the server's
 * `libs/shared/src/labs/parameters/formula.ts`; see `index.ts` for why.
 */

export type FormulaError = 'invalid' | 'missing' | 'divide-by-zero' | 'not-finite';

export interface FormulaResult {
  value?: number;
  error?: FormulaError;
  missing?: string[];
}

type Token =
  | { kind: 'number'; value: number }
  | { kind: 'code'; value: string }
  | { kind: 'op'; value: '+' | '-' | '*' | '/' }
  | { kind: 'paren'; value: '(' | ')' };

const CODE = /^[A-Za-z][A-Za-z0-9_%.-]*/;
const NUMBER = /^\d+(\.\d+)?/;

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
    } else if (char === '+' || char === '-' || char === '*' || char === '/') {
      tokens.push({ kind: 'op', value: char });
      rest = rest.slice(1);
    } else {
      const number = NUMBER.exec(rest);
      const code = number ? null : CODE.exec(rest);
      if (number) {
        tokens.push({ kind: 'number', value: Number(number[0]) });
        rest = rest.slice(number[0].length);
      } else if (code) {
        tokens.push({ kind: 'code', value: code[0].toUpperCase() });
        rest = rest.slice(code[0].length);
      } else {
        return null;
      }
    }
  }
  return tokens.length ? tokens : null;
}

/**
 * Arithmetic only — numbers, codes, + - * /, brackets. Never `eval`: a formula
 * is a string a user typed, and it stays data on this side too.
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

  const factor = (): number => {
    const token = tokens[at];
    if (!token) {
      failure ??= 'invalid';
      return NaN;
    }
    if (token.kind === 'op' && (token.value === '-' || token.value === '+')) {
      at++;
      return (token.value === '-' ? -1 : 1) * factor();
    }
    if (token.kind === 'number') {
      at++;
      return token.value;
    }
    if (token.kind === 'code') {
      at++;
      const value = values[token.value];
      if (value === undefined || value === null || Number.isNaN(value)) {
        missing.add(token.value);
        return NaN;
      }
      return value;
    }
    if (token.kind === 'paren' && token.value === '(') {
      at++;
      const inner = expression();
      const closing = tokens[at];
      if (!closing || closing.kind !== 'paren' || closing.value !== ')') {
        failure ??= 'invalid';
        return NaN;
      }
      at++;
      return inner;
    }
    failure ??= 'invalid';
    return NaN;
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
 */
export function evaluateCalculated(
  columns: TestParameter[],
  entered: Record<string, number | undefined>,
): Map<string, FormulaResult> {
  const values: Record<string, number | undefined> = { ...entered };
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
