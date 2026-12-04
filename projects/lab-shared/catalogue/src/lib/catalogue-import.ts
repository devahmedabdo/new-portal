/**
 * Importing the platform catalogue into a laboratory — the rules both screens
 * follow: the portal operator pushing it into a lab, and the lab pulling it
 * into itself. The two endpoints differ; what they accept and report does not.
 *
 *   portal     GET /tenants/:id/catalogue     POST /tenants/:id/catalogue/import
 *   dashboard  GET /catalogue/available       POST /catalogue/import
 *
 * The import COPIES and is additive: what a lab already has is skipped, never
 * overwritten. That is what makes the button safe to leave enabled — unless the
 * person picks the PLATFORM'S VERSION (`takePlatform`, 2026-12-03): then the
 * selected tests the lab has take the platform's data and their readings'
 * definitions first, never their code, price or reference ranges.
 */

export interface ImportCount {
  created: number;
  /** What the lab already had. The import never overwrites it. */
  skipped: number;
}

export interface CatalogueImportSummary {
  profiles: ImportCount;
  categories: ImportCount;
  tests: ImportCount;
  /** The reusable parameter definitions — one per analyte. */
  parameters: ImportCount;
  /** The analysis-to-parameter rows written for the imported tests. */
  links?: ImportCount;
  /** Tests added to the laboratory's default price list. */
  priced: number;
  /** Lab copies whose platform original has changed since. Reported, not applied. */
  outdated?: number;
  /** Lab copies whose platform original has been retired since. Never removed. */
  deprecated?: number;
  /** What taking the platform's version rewrote — present only when it was asked for. */
  platform?: CataloguePlatformTaken;
}

/** Tests the laboratory had, given the platform's version (`takePlatform`). */
export interface CataloguePlatformTaken {
  tests: number;
  /** Their readings' definitions — name, unit, options. Reference ranges stay the lab's. */
  parameters: number;
  links: { updated: number; added: number; hidden: number; keptForReadings: number };
  /** The server's copy of the rows before they were rewritten; null when nothing was. */
  backup: string | null;
}

export interface CatalogueAvailableCategory {
  _id: string;
  code: string;
  name: string;
  /** Template tests in this category. */
  tests: number;
  /** How many of them the laboratory already has. */
  imported: number;
}

export interface CatalogueAvailableTest {
  _id: string;
  code: string;
  name: string;
  category: string;
  sampleType: string;
  defaultPrice?: number;
  imported: boolean;
}

/** The template, annotated with what one laboratory already holds. */
export interface CatalogueStatus {
  categories: CatalogueAvailableCategory[];
  tests: CatalogueAvailableTest[];
  totals: { tests: number; imported: number };
}

/** Takes exactly ONE of `all` or `categories`. An empty body is rejected. */
export interface CatalogueImportPayload {
  all?: boolean;
  categories?: string[];
  tests?: string[];
  addToPriceList?: boolean;
  /** The selected tests the lab already has take the platform's version. */
  takePlatform?: boolean;
}

/** What the operator chose on the screen. */
export interface CatalogueImportSelection {
  all: boolean;
  categories: readonly string[];
  addToPriceList: boolean;
  /** Tests the lab already has: left as they are (false), or the platform's version (true). */
  takePlatform?: boolean;
}

/** How many template tests the laboratory does not have yet. */
export function outstandingTests(status: CatalogueStatus | null | undefined): number {
  if (!status) return 0;
  return Math.max(0, (status.totals?.tests ?? 0) - (status.totals?.imported ?? 0));
}

/** The endpoint rejects an empty body, so the button waits for a choice. */
export function canImport(selection: Pick<CatalogueImportSelection, 'all' | 'categories'>): boolean {
  return selection.all || selection.categories.length > 0;
}

/**
 * The request body for a selection: `all` OR the picked categories, never both
 * — sending both would leave it to the server to guess which was meant.
 */
export function importPayload(selection: CatalogueImportSelection): CatalogueImportPayload {
  return {
    ...(selection.all ? { all: true } : { categories: [...selection.categories] }),
    addToPriceList: selection.addToPriceList,
    ...(selection.takePlatform ? { takePlatform: true } : {}),
  };
}

export type SummaryLineKey = 'profiles' | 'categories' | 'tests' | 'parameters' | 'links';

/**
 * The count blocks of a result, in the order the import writes them.
 *
 * `links` is included only when the server reports it, so a summary from a
 * backend that predates shared parameters still renders.
 */
export function summaryLines(
  summary: CatalogueImportSummary,
): Array<{ key: SummaryLineKey; created: number; skipped: number }> {
  const lines: Array<{ key: SummaryLineKey; created: number; skipped: number }> = [
    { key: 'profiles', ...summary.profiles },
    { key: 'categories', ...summary.categories },
    { key: 'tests', ...summary.tests },
    { key: 'parameters', ...summary.parameters },
  ];
  if (summary.links) lines.push({ key: 'links', ...summary.links });
  return lines;
}

/** Whether the result carries drift worth telling somebody about. */
export function hasDrift(summary: CatalogueImportSummary | null | undefined): boolean {
  return Boolean(summary && ((summary.outdated ?? 0) > 0 || (summary.deprecated ?? 0) > 0));
}
