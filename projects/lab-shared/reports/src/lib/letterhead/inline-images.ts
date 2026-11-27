import { DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormArray, FormGroup } from '@angular/forms';

/**
 * Images kept INSIDE a record as `data:image/…` URLs — a lab logo, a stamp, a
 * scanned signature, a letterhead picture. The tenant and admin APIs have no
 * file store, so an image travels in the document it belongs to, capped
 * server-side at 400 000 characters (`MAX_INLINE_IMAGE_CHARS`).
 *
 * The picker is `sa-uploader`, which hands a form `File` objects. A form using
 * it for such an image calls `inlineImagesAsPicked` once: a picked file is
 * made to fit the cap and written back into its control as the data URL, so
 * the form value, the change-stack, the preview and the save only ever see
 * strings. The stored image is shown through the uploader's `[existing]`, and
 * removing it sets `''` — which is what the APIs read as "remove".
 *
 * A picture that fits is stored exactly as picked. One that does not is made
 * smaller here — PNG first (crisp, and the only one that keeps transparency),
 * then JPEG for an opaque one, then fewer pixels — rather than refused: a phone
 * photograph of a stamp is several megabytes and nobody should have to resize
 * it by hand first.
 */

/** The APIs' cap on one stored image, in characters of its data URL. */
export const MAX_INLINE_IMAGE_CHARS = 400_000;

/**
 * The largest file the picker takes, in megabytes — NOT the stored size: a
 * bigger picture is shrunk to fit `MAX_INLINE_IMAGE_CHARS`. Finite only
 * because decoding a forty-megapixel file in a tab is slow enough to look
 * broken.
 */
export const MAX_INLINE_IMAGE_MB = 15;

/** The longest edge a shrunk image keeps: a letterhead band is the page's width; a logo prints far smaller. */
const MAX_EDGE = 1600;
/** Shrinking stops here — below it a logo stops being legible, and no real picture gets this far. */
const MIN_EDGE = 120;
/** Each step down keeps three quarters of the edge. */
const STEP = 0.75;
/** Tried in order for an opaque picture once PNG is too big at a size. */
const JPEG_QUALITIES = [0.92, 0.85, 0.75, 0.65];

/** The stored image a control holds, for `[existing]`; null while empty or still holding a picked file. */
export function storedImage(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('The image could not be read.'));
    reader.readAsDataURL(file);
  });
}

/** A picture too big to store that this browser could not decode to shrink it (a HEIC, a TIFF…). */
export class InlineImageTooLarge extends Error {
  constructor() {
    super('The image is too large to store and could not be made smaller.');
  }
}

/** A decoded picture, drawn and encoded at any size. The seam the size search is tested through. */
export interface ImageEncoder {
  width: number;
  height: number;
  /** Any pixel not fully opaque — then only PNG keeps it as it is. */
  transparent: boolean;
  /** The picture with its longest edge `edge` pixels, as a data URL. */
  encode(edge: number, type: 'image/png' | 'image/jpeg', quality?: number): string;
}

/**
 * The first encoding that fits `maxChars`, largest and crispest first: at each
 * size PNG, then (for an opaque picture) JPEG at falling quality, then a
 * smaller size. Null when nothing down to `MIN_EDGE` fits.
 */
export function smallestFitting(image: ImageEncoder, maxChars = MAX_INLINE_IMAGE_CHARS): string | null {
  const longest = Math.max(image.width, image.height);
  for (let edge = Math.min(MAX_EDGE, longest); edge >= Math.min(MIN_EDGE, longest); edge = Math.floor(edge * STEP)) {
    const png = image.encode(edge, 'image/png');
    if (png.length <= maxChars) return png;
    if (image.transparent) continue;
    for (const quality of JPEG_QUALITIES) {
      const jpeg = image.encode(edge, 'image/jpeg', quality);
      if (jpeg.length <= maxChars) return jpeg;
    }
  }
  return null;
}

/**
 * The picked file as a data URL that fits `maxChars`: itself when it already
 * does, otherwise the largest smaller version that does. Throws
 * `InlineImageTooLarge` only for a picture over the cap that this browser
 * cannot decode.
 */
export async function imageToInlineUrl(
  file: File,
  maxChars = MAX_INLINE_IMAGE_CHARS,
  decode: (file: File) => Promise<(ImageEncoder & { close(): void }) | null> = canvasEncoder,
): Promise<string> {
  const original = await fileToDataUrl(file);
  if (original.length <= maxChars) return original;

  const image = await decode(file);
  if (!image) throw new InlineImageTooLarge();
  try {
    const fitted = smallestFitting(image, maxChars);
    if (!fitted) throw new InlineImageTooLarge();
    return fitted;
  } finally {
    image.close();
  }
}

/**
 * Decodes through an `<img>` — which, unlike `createImageBitmap`, takes an SVG
 * too — and draws on one canvas. Null where there is no canvas (a test DOM) or
 * the format is one the browser cannot show.
 */
async function canvasEncoder(file: File): Promise<(ImageEncoder & { close(): void }) | null> {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  const url = URL.createObjectURL(file);
  const close = () => URL.revokeObjectURL(url);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // An SVG with no size of its own reports 0: drawn at the largest size kept.
    const width = img.naturalWidth || MAX_EDGE;
    const height = img.naturalHeight || MAX_EDGE;

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) {
      close();
      return null;
    }
    const draw = (edge: number) => {
      const scale = Math.min(1, edge / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
    };

    // Transparency, read off a small copy: enough to see a cut-out logo's corners.
    draw(256);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let transparent = false;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] < 255) {
        transparent = true;
        break;
      }
    }

    return {
      width,
      height,
      transparent,
      encode: (edge, type, quality) => {
        draw(edge);
        return canvas.toDataURL(type, quality);
      },
      close,
    };
  } catch {
    close();
    return null;
  }
}

/** What the picker's error line says when a picture cannot be stored, in the page's language. */
function tooLargeMessage(): string {
  const english = typeof document !== 'undefined' && document.documentElement.lang === 'en';
  return english
    ? 'This picture is too large and could not be made smaller here. Save it as PNG or JPEG and pick it again.'
    : 'هذه الصورة كبيرة ولم يمكن تصغيرها هنا. احفظها بصيغة PNG أو JPEG ثم اخترها مرة أخرى.';
}

/**
 * Replaces every picked `File` in the form — at any depth, including controls
 * added to a FormArray later — with its data URL, made to fit the APIs' cap.
 * The control is PENDING while that happens, so a save cannot send the file
 * itself. A picture that cannot be stored puts back what the control held
 * before, with the reason on its error line.
 */
export function inlineImagesAsPicked(form: FormGroup, destroyRef: DestroyRef): void {
  const reading = new WeakSet<File>();
  // What each image control held before a file was picked into it.
  const stored = new WeakMap<AbstractControl, string>();
  const remember = () => {
    for (const control of leavesOf(form)) {
      const value = control.value;
      // An image control emptied on purpose is remembered empty, not as the image it no longer holds.
      if (typeof value === 'string' && (value.startsWith('data:image/') || stored.has(control))) stored.set(control, value);
    }
  };
  remember();

  form.valueChanges.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => {
    remember();
    for (const control of leavesOf(form)) {
      const value = control.value;
      if (typeof File === 'undefined' || !(value instanceof File) || reading.has(value)) continue;
      const file = value;
      reading.add(file);
      control.markAsPending();

      void imageToInlineUrl(file).then(
        (url) => {
          // Only if nothing replaced the pick while it was being read.
          if (control.value !== file) return;
          control.setValue(url);
          control.markAsDirty();
        },
        () => {
          if (control.value !== file) return;
          control.setValue(stored.get(control) ?? '');
          control.setErrors({ server: tooLargeMessage() });
          control.markAsTouched();
        },
      );
    }
  });
}

function leavesOf(control: AbstractControl): AbstractControl[] {
  if (control instanceof FormGroup) return Object.values(control.controls).flatMap(leavesOf);
  if (control instanceof FormArray) return control.controls.flatMap(leavesOf);
  return [control];
}
