/*
 * Public API Surface of space-lab-reports
 *
 * The laboratory result report — its look and its page — shared by the
 * dashboard and the portal, so both draw exactly the same report.
 */

export * from './lib/report-design.models';
export * from './lib/sheet/patient-age';
export * from './lib/letterhead/inline-images';
export * from './lib/sample/report-sample';
export * from './lib/sample/sample-logo';
export * from './lib/letterhead/letterhead-block';
export * from './lib/sheet/report-content';
export * from './lib/sheet/report-sheet';
export * from './lib/sheet/report-test-renderer';
export * from './lib/sheet/histogram/report-histogram';
export * from './lib/output/report-output';
export * from './lib/letterhead/letterhead-presets';
export * from './lib/letterhead/letterhead-form';
export * from './lib/letterhead/letterhead-designer';
export * from './lib/settings/report-settings-form';
export * from './lib/settings/report-settings';
export * from './lib/output/report-page-plan';
export * from './lib/output/report-page-draw';
export * from './lib/output/report-pages';
export * from './lib/output/report-preview';
export * from './lib/interpretation/interpretation-rules';
