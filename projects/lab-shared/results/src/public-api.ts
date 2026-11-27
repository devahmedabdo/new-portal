/*
 * Public API Surface of @lab-shared/results
 *
 * The result entry form — one analysis's sheet, typed field by field, with the
 * live preview of every reading — shared by the lab app (a real visit item)
 * and the portal (a sample patient, to try an analysis while improving it).
 * What stands behind the form is a `ResultEntryBackend` each app provides
 * under `RESULT_ENTRY_BACKEND`.
 *
 * With it: the preview rules (`result-sheet/`, mirrors of the server's), a
 * culture's result and its entry, the picture downscale, and the one-line
 * rendering of a reference range.
 */

export * from './lib/result-entry.models';
export * from './lib/result-entry-backend';
export * from './lib/result-entry-modal';
export * from './lib/result-sheet';
export * from './lib/culture/culture.models';
export * from './lib/culture/culture-entry';
export * from './lib/downscale-image';
export * from './lib/format-range';
