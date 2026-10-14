import { describe, expect, it } from 'vitest';

import { MoneyPipe, formatMoney } from './money.pipe';

/**
 * The pipe that replaced 69 `money(x)` method calls across 23 templates.
 *
 * Angular re-evaluates every method call in every binding on every
 * change-detection pass, so a purchase order ran one `toLocaleString` per line
 * per pass for a figure that changes only when somebody types. A pure pipe
 * caches on its argument instead.
 */
describe('MoneyPipe', () => {
  const pipe = new MoneyPipe();

  it('groups and pads to two places', () => {
    expect(pipe.transform(1260000)).toBe('1,260,000.00');
    expect(pipe.transform(3.15)).toBe('3.15');
    expect(pipe.transform(3.1)).toBe('3.10');
  });

  it('renders a missing figure as a dash, and zero as zero', () => {
    // Different facts: an amount owed of 0 is settled, an amount owed of `—` is
    // unknown. Rendering the second as `0.00` claims knowledge the app has not
    // got.
    expect(pipe.transform(null)).toBe('—');
    expect(pipe.transform(undefined)).toBe('—');
    expect(pipe.transform(0)).toBe('0.00');
  });

  it('rounds half-up at the second place, as the function it replaced did', () => {
    expect(pipe.transform(2.005)).toBe('2.01');
    expect(pipe.transform(-1234.567)).toBe('-1,234.57');
  });

  it('is exactly the function four models files each carried', () => {
    // `stock.models`, `manufacturing.models`, `purchasing.models` and
    // `treasury.models` held byte-identical copies. The pipe must not drift
    // from them while callers outside templates still use the function.
    for (const value of [0, 1, 1234.5, -7.005, 1e6, null, undefined]) {
      expect(pipe.transform(value)).toBe(formatMoney(value));
    }
  });

  it('is pure, so Angular may cache it', () => {
    // A pure pipe fed a fresh object every pass recomputes every pass and is
    // SLOWER than the method it replaced. This one takes a primitive, which is
    // what makes the caching real.
    const meta = (MoneyPipe as unknown as { ɵpipe?: { pure?: boolean } }).ɵpipe;
    expect(meta?.pure).not.toBe(false);
  });
});
