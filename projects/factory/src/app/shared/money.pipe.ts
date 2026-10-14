import { Pipe, PipeTransform } from '@angular/core';

/**
 * A money figure, grouped and to two places — `1,260,000.00`.
 *
 * ## Why a pipe and not the function it replaces
 *
 * `money(x)` in a template is a METHOD CALL, and Angular re-evaluates every
 * method call in every binding on every change-detection pass. On a purchase
 * order that is one `toLocaleString` per line per pass, plus the footer, for a
 * figure that changes when somebody types and at no other time.
 *
 * A **pure** pipe is memoised on its argument: the transform runs once per
 * distinct value and the cached string is returned for every pass after. Same
 * output, and the cost stops scaling with how often anything else on the screen
 * moves.
 *
 * ## It is pure, and the input is a primitive — which is what makes that true
 *
 * A pure pipe caches against the identity of its argument, so a pipe fed a
 * freshly-built object or array recomputes every pass anyway and is *slower*
 * than the method it replaced. This one takes a number, so the cache actually
 * holds.
 *
 * ## `null` is a dash, not a zero
 *
 * A figure nobody has recorded and a figure that is genuinely zero are
 * different facts, and the four copies of `formatMoney` this replaces all made
 * that distinction. An amount owed of `0` is settled; an amount owed of `—` is
 * unknown, and rendering the second as `0.00` is how a screen quietly claims to
 * know something it does not.
 *
 * ## en-US grouping, in an Arabic-first app
 *
 * Deliberate, and inherited from the functions this replaces: the ERP's figures
 * are read alongside bank statements and supplier invoices that use Western
 * digits, and a total whose digits change shape between the screen and the
 * document it is checked against is a total nobody can check.
 */
@Pipe({ name: 'money', pure: true })
export class MoneyPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    return formatMoney(value);
  }
}

/**
 * The formatting itself, for the callers that are not templates.
 *
 * Four byte-identical copies of this lived in `stock.models`,
 * `manufacturing.models`, `purchasing.models` and `treasury.models`. They agree
 * today; four copies of a rounding rule are four chances to disagree tomorrow,
 * and a total that reads differently on two screens is the kind of thing nobody
 * reports as a bug because each screen looks right on its own.
 */
export function formatMoney(value: number | null | undefined): string {
  if (value == null) return '—';
  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
