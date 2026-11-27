/**
 * Scales a picked picture down before it is uploaded.
 *
 * A microscope photograph off a phone is 3–5 MB and 4000 px wide. Nothing on a
 * report can use that: the picture prints at most 90 mm tall, and the report
 * carries it as a `data:` URL, so every megabyte of it is a megabyte in every
 * response that report is assembled into.
 *
 * Done on THIS side rather than the server's because it is where the cost
 * lands: a technician on a clinic's upstream waits for the original to go up
 * before the server can shrink it, and scaling here means the bytes were never
 * sent. The server's 4 MB limit stays as the backstop for anything that does
 * not come through this.
 */

/** The longest edge a stored picture keeps, in pixels. */
export const MAX_IMAGE_EDGE = 1600;

/** JPEG quality. 0.85 is where the artefacts stop being visible on a photograph. */
const QUALITY = 0.85;

/** What to upload, and what to call it. */
export interface DownscaledImage {
  blob: Blob;
  name: string;
}

/**
 * The picture, no larger than `MAX_IMAGE_EDGE` on its longest side.
 *
 * A picture already small enough is returned UNTOUCHED — re-encoding it would
 * lose detail for nothing, and a PNG of a gel with sharp edges is exactly the
 * case where that shows.
 */
export async function downscaleImage(file: File): Promise<DownscaledImage> {
  // Called through a promise: where `createImageBitmap` is missing entirely it
  // throws on the CALL rather than rejecting, and losing the picture over a
  // scaling step that was only an optimisation is not a trade worth making.
  const bitmap = await Promise.resolve()
    .then(() => (typeof createImageBitmap === 'function' ? createImageBitmap(file) : null))
    .catch(() => null);
  if (!bitmap) return { blob: file, name: file.name };

  const longest = Math.max(bitmap.width, bitmap.height);
  if (longest <= MAX_IMAGE_EDGE) {
    bitmap.close?.();
    return { blob: file, name: file.name };
  }

  const scale = MAX_IMAGE_EDGE / longest;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);

  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close?.();
    return { blob: file, name: file.name };
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', QUALITY),
  );
  // A canvas that would not encode is not a reason to lose the picture.
  if (!blob) return { blob: file, name: file.name };

  return { blob, name: file.name.replace(/\.[^.]+$/, '') + '.jpg' };
}
