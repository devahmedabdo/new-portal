/*
 * Public API Surface of @lab-shared/models
 *
 * The laboratory's domain types that the lab app and the portal both read:
 * record basics, the enums of results and reference intervals, reference
 * profiles, and an analysis's parameters. Types and plain functions only — no
 * Angular — so any entry of lab-shared can build on them.
 *
 * The lab app's own model files (`core/models/lis.*`, the catalogue's and the
 * reference profiles' models) re-export these, so there is one declaration of
 * each and nothing to drift.
 */

export * from './lib/lis.models';
export * from './lib/lis.enums';
export * from './lib/reference-profiles.models';
export * from './lib/parameters.models';
export * from './lib/doctor-title';
