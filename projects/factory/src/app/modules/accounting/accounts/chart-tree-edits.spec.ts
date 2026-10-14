import { describe, expect, it } from 'vitest';

import { ChartNode } from '../data-access/accounting.models';
import { ChartOfAccountsPage } from './chart-of-accounts-page';

/**
 * Folding a save into the chart instead of reloading it.
 *
 * `load()` replaces the whole tree with a fresh `depth`-level fetch, and every
 * branch opened past that depth was its own request — so reloading after a save
 * COLLAPSED the chart. Adding three sub-accounts under one heading meant
 * re-opening the same path three times.
 *
 * These are the cases where "just edit the array" is not obvious, and every one
 * of them is silent on screen if it is wrong: a count that drifts from reality
 * leaves a chevron that opens onto nothing, and an insert into a branch that was
 * never loaded renders one child and claims it is all of them.
 */

/** Reaches the private tree helpers — they are pure and this is what they are. */
const page = ChartOfAccountsPage.prototype as any;

function node(code: string, extra: Partial<ChartNode> = {}): ChartNode {
  return {
    _id: code,
    code,
    name: { ar: code, en: code },
    hint: null,
    accountType: 'asset',
    normalBalance: 'debit',
    isActive: true,
    isSystem: false,
    parentId: null,
    childrenCount: 0,
    isPostable: true,
    balance: 0,
    children: [],
    ...extra,
  } as ChartNode;
}

/** A loaded branch: `children.length === childrenCount`. */
function loadedParent(code: string, children: ChartNode[]): ChartNode {
  return node(code, {
    children,
    childrenCount: children.length,
    isPostable: false,
  });
}

describe('inserting a saved account', () => {
  it('puts it in code order inside a loaded branch', () => {
    const tree = [loadedParent('1100', [node('1110', { parentId: '1100' }), node('1130', { parentId: '1100' })])];

    const next = page.addNode(tree, node('1120', { parentId: '1100' }));

    expect(next[0].children.map((c: ChartNode) => c.code)).toEqual(['1110', '1120', '1130']);
    expect(next[0].childrenCount).toBe(3);
  });

  /**
   * THE case that renders a lie. A branch with `childrenCount: 4` and no loaded
   * `children` has never been expanded; `flatten` reads a non-empty `children`
   * as "loaded and open", so pushing one account in would show a heading holding
   * exactly one child and claim that was all of them.
   */
  it('only counts it under a branch that was never expanded', () => {
    const tree = [node('1100', { childrenCount: 4, children: [], isPostable: false })];

    const next = page.addNode(tree, node('1120', { parentId: '1100' }));

    expect(next[0].children).toHaveLength(0);
    expect(next[0].childrenCount).toBe(5);
  });

  it('inserts under a childless parent, where nothing is hidden', () => {
    const tree = [node('1100', { childrenCount: 0, children: [] })];

    const next = page.addNode(tree, node('1110', { parentId: '1100' }));

    expect(next[0].children.map((c: ChartNode) => c.code)).toEqual(['1110']);
    expect(next[0].childrenCount).toBe(1);
  });

  /** A parent with a child takes no entries, whatever it was a moment ago. */
  it('stops the new parent being postable', () => {
    const tree = [node('1100', { isPostable: true })];

    expect(page.addNode(tree, node('1110', { parentId: '1100' }))[0].isPostable).toBe(false);
  });

  it('places a new root in code order', () => {
    const tree = [node('1000'), node('3000')];

    const next = page.addNode(tree, node('2000'));

    expect(next.map((n: ChartNode) => n.code)).toEqual(['1000', '2000', '3000']);
  });

  it('reaches a parent nested deeper than the top level', () => {
    const tree = [loadedParent('1000', [loadedParent('1100', [node('1110', { parentId: '1100' })])])];

    const next = page.addNode(tree, node('1120', { parentId: '1100' }));

    expect(next[0].children[0].children.map((c: ChartNode) => c.code)).toEqual(['1110', '1120']);
    expect(next[0].children[0].childrenCount).toBe(2);
    // The grandparent is untouched — it gained no direct child.
    expect(next[0].childrenCount).toBe(1);
  });
});

describe('removing an account', () => {
  it('drops it and decrements the count of whatever held it', () => {
    const tree = [loadedParent('1100', [node('1110', { parentId: '1100' }), node('1120', { parentId: '1100' })])];

    const next = page.dropNode(tree, '1110');

    expect(next[0].children.map((c: ChartNode) => c.code)).toEqual(['1120']);
    expect(next[0].childrenCount).toBe(1);
  });

  it('drops a root without touching anything else', () => {
    const tree = [node('1000'), node('2000')];

    expect(page.dropNode(tree, '1000').map((n: ChartNode) => n.code)).toEqual(['2000']);
  });

  /** An unchanged tree is returned by reference, so nothing re-renders. */
  it('leaves the tree alone when the id is not in it', () => {
    const tree = [loadedParent('1100', [node('1110', { parentId: '1100' })])];

    expect(page.dropNode(tree, 'nope')).toBe(tree);
  });
});

describe('patching an account', () => {
  it('updates one node in place, however deep', () => {
    const tree = [loadedParent('1000', [loadedParent('1100', [node('1110', { parentId: '1100' })])])];

    const next = page.patchNode(tree, '1110', { isActive: false });

    expect(next[0].children[0].children[0].isActive).toBe(false);
    // Everything above it keeps its own state.
    expect(next[0].children[0].childrenCount).toBe(1);
  });
});
