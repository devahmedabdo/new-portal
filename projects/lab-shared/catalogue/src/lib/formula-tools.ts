/**
 * What a parameter's formula may use beyond the codes, listed beside the
 * formula field on both parameter forms (the lab's and the portal's). The
 * engine is the server's `libs/shared/src/labs/parameters/formula.ts`, mirrored
 * by `@lab-shared/results`; a tool added there is listed here.
 *
 * `code` is shown as typed (Latin, left to right); `key` names its line under
 * `<prefix>.formulaTools.<key>` in each app's own bundle.
 */
export interface FormulaTool {
  key: 'operators' | 'minMax' | 'age' | 'sex' | 'egfr';
  code: string;
}

export const FORMULA_TOOLS: readonly FormulaTool[] = [
  { key: 'operators', code: '+ - * / ^ ( )' },
  { key: 'minMax', code: 'MIN(A, B)  MAX(A, B)' },
  { key: 'age', code: 'AGE' },
  { key: 'sex', code: 'FEMALE  MALE' },
  { key: 'egfr', code: 'EGFR(CREA)' },
];
