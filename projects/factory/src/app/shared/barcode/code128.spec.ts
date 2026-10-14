import { describe, expect, it } from 'vitest';

import { code128Svg, encodeCode128B } from './code128';

/**
 * A barcode that encodes the WRONG value scans cleanly and identifies the wrong
 * reel — which is worse than one that does not scan at all. So the checksum and
 * the module geometry are asserted against hand-computed values rather than
 * against whatever the implementation happens to produce.
 */
describe('Code 128B', () => {
  it('computes the checksum by POSITION, not by a plain sum', () => {
    /*
     * Hand-computed for "AB":
     *   Start B = 104
     *   'A' → 65 − 32 = 33, at position 1
     *   'B' → 66 − 32 = 34, at position 2
     *   (104 + 33×1 + 34×2) mod 103 = 205 mod 103 = 102
     */
    expect(encodeCode128B('AB')?.checksum).toBe(102);
  });

  it('catches a transposition, which a plain sum would not', () => {
    // "AB" and "BA" contain the same characters. A sum weighted by position is
    // the only thing that tells them apart — and mis-scanning `JR-125` as
    // `JR-215` is exactly the failure this prevents.
    const ab = encodeCode128B('AB')?.checksum;
    const ba = encodeCode128B('BA')?.checksum;
    expect(ab).not.toBe(ba);
  });

  it('is 11 modules per symbol plus 13 for the stop', () => {
    // start + 2 characters + checksum = 4 symbols × 11, then the stop's 13.
    expect(encodeCode128B('AB')?.modules).toBe(4 * 11 + 13);

    // And it scales exactly: one more character is one more symbol.
    expect(encodeCode128B('ABC')?.modules).toBe(5 * 11 + 13);
  });

  it('encodes a real lot code', () => {
    const symbol = encodeCode128B('JR-2026-00125');
    expect(symbol).toBeTruthy();
    // 13 characters + start + checksum = 15 symbols, plus the stop.
    expect(symbol?.modules).toBe(15 * 11 + 13);
  });

  it('REFUSES what it cannot represent rather than dropping it', () => {
    // A dropped character produces a barcode that scans cleanly as a DIFFERENT
    // code. Returning null makes the caller print text and no barcode, which is
    // a label somebody reads rather than a label that lies.
    expect(encodeCode128B('لفة-١٢٣')).toBeNull();
    expect(encodeCode128B('LOT')).toBeNull();
    expect(encodeCode128B('')).toBeNull();
  });

  it('draws only the bars, never the spaces', () => {
    const symbol = encodeCode128B('A');
    // Three bars per symbol, and the stop pattern carries four.
    const symbols = 3; // start + 'A' + checksum
    expect(symbol?.bars.length).toBe(symbols * 3 + 4);
  });

  it('leaves a quiet zone, without which a scanner finds no edges', () => {
    const svg = code128Svg('AB', { moduleWidth: 2, height: 40 });
    expect(svg).toBeTruthy();
    // 10 modules each side, at 2px, on top of the symbol's own width.
    const expected = (4 * 11 + 13 + 20) * 2;
    expect(svg).toContain(`width="${expected}"`);
    // And the first bar starts AFTER the quiet zone, never at zero.
    expect(svg).not.toContain('<rect x="0" y="0"');
  });

  it('renders as vectors, because a label is printed rather than viewed', () => {
    const svg = code128Svg('LOT-00001');
    expect(svg).toContain('<svg');
    expect(svg).toContain('shape-rendering="crispEdges"');
  });

  it('gives back nothing when it cannot encode, rather than an empty symbol', () => {
    expect(code128Svg('لفة')).toBeNull();
  });
});

/**
 * The pattern table is 107 transcribed constants, and a single wrong digit
 * produces a barcode that scans as a DIFFERENT character — the exact failure the
 * checksum exists to catch, arriving from inside the encoder where the checksum
 * cannot see it.
 *
 * Every symbol in Code 128 is exactly 11 modules wide, so a mistyped pattern is
 * one module out and the total width betrays it. These walk the table through
 * the encoder rather than reaching into it.
 */
describe('the Code 128 pattern table', () => {
  it('holds every character of subset B at exactly 11 modules', () => {
    // ASCII 32..126 is the whole of subset B: 95 characters, 95 patterns.
    for (let code = 32; code <= 126; code += 1) {
      const symbol = encodeCode128B(String.fromCharCode(code));
      // start + the character + checksum = 3 symbols, then the stop's 13.
      expect(symbol?.modules).toBe(3 * 11 + 13);
    }
  });

  it('reaches every checksum value without falling off the table', () => {
    /*
     * The checksum can be anything 0..102, which reaches eight patterns no
     * single character does. A missing entry there yields `undefined`, whose
     * digits parse to NaN — so the width stops being a number rather than
     * being merely wrong.
     */
    const seen = new Set<number>();
    for (let a = 32; a <= 126; a += 1) {
      for (let b = 32; b <= 126; b += 1) {
        const symbol = encodeCode128B(
          String.fromCharCode(a) + String.fromCharCode(b),
        );
        expect(Number.isFinite(symbol?.modules)).toBe(true);
        seen.add(symbol!.checksum);
      }
    }
    // All 103 checksum values, every one of them a real pattern.
    expect(seen.size).toBe(103);
  });
});
