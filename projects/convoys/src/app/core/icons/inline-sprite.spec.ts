import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { InlineIconSprite } from './inline-sprite';

/**
 * The bug this guards against: offline, in the installed app, every icon came
 * back blank while the rest of the screen loaded from the cache. Inlining is
 * what removes the external `<use>` reference that caused it, so what matters
 * is that after `inline()` the sprite's ids are addressable inside the
 * document — and that a failed fetch leaves the app on the old path rather
 * than with no icons at all.
 */
const SPRITE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
  <svg id="flask" cat="tools" viewBox="0 0 24 24"><path d="M8 2H16"/></svg>
  <svg id="check-mark" cat="status" dir="ltr" viewBox="0 0 24 24"><path d="M5 12l4 4"/></svg>
</svg>`;

describe('InlineIconSprite', () => {
  let document: Document;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    document = TestBed.inject(DOCUMENT);
    document.getElementById('sa-icon-sprite')?.remove();
  });

  afterEach(() => {
    document.getElementById('sa-icon-sprite')?.remove();
  });

  it('makes every icon addressable as a same-document id', async () => {
    globalThis.fetch = (() =>
      Promise.resolve(new Response(SPRITE, {
        status: 200,
        headers: { 'Content-Type': 'image/svg+xml' },
      }))) as typeof fetch;

    await expect(TestBed.inject(InlineIconSprite).inline()).resolves.toBe(true);

    expect(document.getElementById('flask')).not.toBeNull();
    expect(document.getElementById('check-mark')).not.toBeNull();
  });

  it('inlines once, however many times it is asked', async () => {
    globalThis.fetch = (() =>
      Promise.resolve(new Response(SPRITE, { status: 200 }))) as typeof fetch;

    const sprite = TestBed.inject(InlineIconSprite);
    await sprite.inline();
    await sprite.inline();

    expect(document.querySelectorAll('#sa-icon-sprite')).toHaveLength(1);
  });

  it('reports failure instead of inlining a broken file', async () => {
    globalThis.fetch = (() =>
      Promise.resolve(new Response('<svg><unclosed>', { status: 200 }))) as typeof fetch;

    // False keeps the icon path pointing at the external sprite, which is the
    // behaviour that at least still works online.
    await expect(TestBed.inject(InlineIconSprite).inline()).resolves.toBe(false);
    expect(document.getElementById('sa-icon-sprite')).toBeNull();
  });

  it('reports failure when the sprite cannot be fetched at all', async () => {
    globalThis.fetch = (() => Promise.reject(new Error('offline'))) as typeof fetch;

    await expect(TestBed.inject(InlineIconSprite).inline()).resolves.toBe(false);
    expect(document.getElementById('sa-icon-sprite')).toBeNull();
  });
});
