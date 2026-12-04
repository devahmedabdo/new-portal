/*
 * Public API Surface of space-core-lab-catalogue
 *
 * The laboratory-catalogue rules the dashboard and the portal must agree on:
 * making a parameter from a test, editing an analysis's parameter links, and
 * importing the platform catalogue. Framework-free on purpose — plain functions
 * each app calls from its own components, so the two screens cannot drift into
 * two versions of the same rule.
 */

export * from './lib/quick-parameter';
export * from './lib/parameter-code';
export * from './lib/parameter-links';
export * from './lib/test-sections';
export * from './lib/catalogue-import';
export * from './lib/reference-conditions';
export * from './lib/tubes';
export * from './lib/clinical-questions';
export * from './lib/formula-tools';
