import { describe, expect, it } from 'vitest';

import { categoryText, lineName } from './chart-labels';

/**
 * The overview's charts drew a line's ID under its column and `[object Object]`
 * beside every waste bar: the endpoint sends categories that are not display
 * text, and `<app-chart>` stringifies whatever it is handed.
 */
describe('chart labels', () => {
  const lines = [
    { _id: '6a9ebab3a7fa7fe701fbf13e', label: 'Paper Production Line 1' },
    { _id: '6a9ebab3a7fa7fe701fbf140', label: 'Line 2' },
  ];

  it('names a line by its id', () => {
    expect(lineName(lines, '6a9ebab3a7fa7fe701fbf13e', 'No line')).toBe('Paper Production Line 1');
  });

  it('says so for runs whose order names no line', () => {
    expect(lineName(lines, 'unassigned', 'No line')).toBe('No line');
  });

  it('falls back to a short id while the names load, never to a blank', () => {
    expect(lineName([], '6a9ebab3a7fa7fe701fbf13e', 'No line')).toBe('#fbf13e');
  });

  it('localizes a stored { ar, en } name', () => {
    const name = { ar: 'هالك قابل للاسترجاع', en: 'Recoverable broke' };
    expect(categoryText(name, 'ar')).toBe('هالك قابل للاسترجاع');
    expect(categoryText(name, 'en')).toBe('Recoverable broke');
  });

  it('passes a plain code through', () => {
    expect(categoryText('WST-01', 'en')).toBe('WST-01');
  });
});
