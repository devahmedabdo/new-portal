import { DestroyRef } from '@angular/core';
import { FormArray, FormControl, FormGroup } from '@angular/forms';
import { describe, expect, it, vi } from 'vitest';

import {
  ImageEncoder,
  InlineImageTooLarge,
  MAX_INLINE_IMAGE_CHARS,
  fileToDataUrl,
  imageToInlineUrl,
  inlineImagesAsPicked,
  smallestFitting,
  storedImage,
} from './inline-images';

const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const png = (name = 'logo.png') => new File([PNG_BYTES], name, { type: 'image/png' });
const destroyRef = { onDestroy: () => () => undefined } as unknown as DestroyRef;

describe('images kept inside a record', () => {
  it('shows only a stored image, never a file still being read', () => {
    expect(storedImage('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(storedImage('')).toBeNull();
    expect(storedImage(png())).toBeNull();
  });

  it('reads a file into a data URL', async () => {
    expect(await fileToDataUrl(png())).toMatch(/^data:image\/png;base64,/);
  });

  it('writes a picked file back as its data URL, inside arrays too', async () => {
    const signatures = new FormArray([new FormGroup({ image: new FormControl<unknown>('') })]);
    const form = new FormGroup({ logo: new FormControl<unknown>(''), signatures });
    inlineImagesAsPicked(form, destroyRef);

    form.get('logo')?.setValue(png());
    signatures.at(0).get('image')?.setValue(png('signature.png'));

    await vi.waitFor(() => {
      expect(String(form.get('logo')?.value)).toMatch(/^data:image\/png;base64,/);
      expect(String(signatures.at(0).get('image')?.value)).toMatch(/^data:image\/png;base64,/);
    });
  });

  it('keeps a later choice rather than the file it replaced', async () => {
    const form = new FormGroup({ logo: new FormControl<unknown>('') });
    inlineImagesAsPicked(form, destroyRef);

    form.get('logo')?.setValue(png());
    form.get('logo')?.setValue('');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(form.get('logo')?.value).toBe('');
  });
});

/**
 * A picture too big to store is made smaller rather than refused. The search
 * is tested through a stand-in encoder whose output grows with the edge and,
 * for JPEG, with the quality — the shape real encoders have.
 */
describe('a picture too big to store is made to fit', () => {
  function encoder(width: number, height: number, transparent: boolean) {
    const calls: { edge: number; type: string; quality?: number }[] = [];
    const image: ImageEncoder & { calls: typeof calls } = {
      width,
      height,
      transparent,
      calls,
      encode: (edge, type, quality) => {
        calls.push({ edge, type, quality });
        const size = type === 'image/png' ? edge * 400 : Math.round(edge * 200 * (quality ?? 1));
        return `data:${type};base64,${'A'.repeat(size)}`;
      },
    };
    return image;
  }

  it('never keeps more than 1600 pixels on the longest edge, and tries PNG first', () => {
    const image = encoder(4000, 3000, false);
    smallestFitting(image, 10_000_000);
    expect(image.calls[0]).toEqual({ edge: 1600, type: 'image/png', quality: undefined });
  });

  it('an opaque picture goes to JPEG before it loses pixels', () => {
    const image = encoder(4000, 3000, false);
    const fitted = smallestFitting(image, 300_000)!;
    expect(fitted.startsWith('data:image/jpeg')).toBe(true);
    // 1600 px PNG is 640 000 characters; JPEG at 0.92 is 294 400 — it fits at full size.
    expect(image.calls.at(-1)).toEqual({ edge: 1600, type: 'image/jpeg', quality: 0.92 });
  });

  it('a transparent one stays PNG — it loses pixels instead of its transparency', () => {
    const image = encoder(2000, 2000, true);
    const fitted = smallestFitting(image, 300_000)!;
    expect(fitted.startsWith('data:image/png')).toBe(true);
    expect(image.calls.every((call) => call.type === 'image/png')).toBe(true);
    expect(fitted.length).toBeLessThanOrEqual(300_000);
  });

  it('gives up only below a legible size', () => {
    expect(smallestFitting(encoder(2000, 2000, true), 1_000)).toBeNull();
  });

  it('keeps a picture that already fits exactly as picked, and shrinks one that does not', async () => {
    const decode = vi.fn(async () => ({ ...encoder(3000, 2000, false), close: () => undefined }));
    expect(await imageToInlineUrl(png(), MAX_INLINE_IMAGE_CHARS, decode)).toMatch(/^data:image\/png;base64,/);
    expect(decode).not.toHaveBeenCalled();

    // ~333 000 characters as it is, over a 300 000 cap: shrunk, to JPEG at full size.
    const big = new File([new Uint8Array(250_000)], 'stamp.jpg', { type: 'image/jpeg' });
    const shrunk = await imageToInlineUrl(big, 300_000, decode);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(shrunk.startsWith('data:image/jpeg')).toBe(true);
    expect(shrunk.length).toBeLessThanOrEqual(300_000);
  });

  it('a picture over the cap the browser cannot decode is refused, not stored', async () => {
    const big = new File([new Uint8Array(400)], 'scan.heic', { type: 'image/heic' });
    await expect(imageToInlineUrl(big, 400, async () => null)).rejects.toBeInstanceOf(InlineImageTooLarge);
  });

  it('in the form: pending while it works; when it cannot be stored, the earlier image back and the reason shown', async () => {
    const form = new FormGroup({ logo: new FormControl<unknown>('data:image/png;base64,EARLIER') });
    inlineImagesAsPicked(form, destroyRef);
    // Over the APIs' cap, in a DOM that cannot decode it (as a HEIC is in a real browser).
    const huge = new File([new Uint8Array(MAX_INLINE_IMAGE_CHARS)], 'scan.png', { type: 'image/png' });

    form.get('logo')?.setValue(huge);
    expect(form.get('logo')?.pending).toBe(true);
    expect(form.pending).toBe(true);

    await vi.waitFor(() => expect(form.get('logo')?.value).toBe('data:image/png;base64,EARLIER'));
    expect(form.get('logo')?.errors?.['server']).toBeTruthy();
    expect(form.get('logo')?.touched).toBe(true);
  });

  it('…and an image removed before such a pick stays removed', async () => {
    const form = new FormGroup({ logo: new FormControl<unknown>('data:image/png;base64,EARLIER') });
    inlineImagesAsPicked(form, destroyRef);
    form.get('logo')?.setValue('');
    form.get('logo')?.setValue(new File([new Uint8Array(MAX_INLINE_IMAGE_CHARS)], 'scan.png', { type: 'image/png' }));

    await vi.waitFor(() => expect(form.get('logo')?.errors?.['server']).toBeTruthy());
    expect(form.get('logo')?.value).toBe('');
  });
});
