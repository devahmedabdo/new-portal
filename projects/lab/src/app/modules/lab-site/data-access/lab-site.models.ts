import { Localized } from '@space/core-translate';

/**
 * The lab's own page at `<service code>.spacea.dev` — `/lab-site` (contract:
 * apps/lab/src/modules/lab-site/FRONTEND.md). Mirrors `labSiteContentSchema`.
 */

/** The page's one colour — the server's palette (`SITE_ACCENTS`), same keys and hexes. */
export const SITE_ACCENTS = {
  blue: '#007aff',
  teal: '#0f766e',
  green: '#15803d',
  red: '#c81e1e',
  purple: '#6d28d9',
  navy: '#1e3a8a',
  orange: '#c2410c',
} as const;
export type SiteAccent = keyof typeof SITE_ACCENTS;

/** A card's icon — the server draws them (`SITE_ICONS`). */
export const SITE_ICONS = ['flask', 'drop', 'doc', 'wa', 'home', 'clock', 'shield', 'heart', 'star', 'bolt', 'baby', 'check'] as const;
export type SiteIcon = (typeof SITE_ICONS)[number];

export const MAX_SITE_PHONES = 4;
export const MAX_SITE_SECTIONS = 12;
export const MAX_SITE_ITEMS = 12;
export const MAX_FEATURED_TESTS = 30;

export const SITE_SECTION_TYPES = ['text', 'cards', 'tests', 'packages', 'faq', 'branches'] as const;
export type LabSiteSectionType = (typeof SITE_SECTION_TYPES)[number];

export interface LabSiteBranch {
  branchId: string;
  show: boolean;
  hours: string;
  mapUrl: string;
}

export type LabSiteSection =
  | { type: 'text'; id: string; title: string; body: string; image: string }
  | { type: 'cards'; id: string; title: string; items: { icon: SiteIcon; title: string; text: string }[] }
  | { type: 'tests'; id: string; title: string; testIds: string[]; showPrices: boolean }
  | { type: 'packages'; id: string; title: string; items: { name: string; includes: string; price: number | null; oldPrice: number | null }[] }
  | { type: 'faq'; id: string; title: string; items: { q: string; a: string }[] }
  | { type: 'branches'; id: string; title: string };

export interface LabSiteContent {
  lang: 'ar' | 'en';
  tagline: string;
  accent: SiteAccent;
  cover: string;
  phones: string[];
  whatsapp: string;
  email: string;
  facebook: string;
  instagram: string;
  mapUrl: string;
  hours: string;
  homeVisits: { enabled: boolean; note: string };
  sections: LabSiteSection[];
  branches: LabSiteBranch[];
}

/** Where the page is in its life. */
export type LabSiteState = 'draft' | 'published' | 'unpublished';

export interface LabSiteTest {
  id: string;
  name: string;
  category: string;
  price: number | null;
}

export interface LabSiteView {
  content: LabSiteContent;
  siteState: LabSiteState;
  publishedAt: string | null;
  /** Null: the service code cannot be an internet address. */
  code: string | null;
  url: string | null;
  /** Published through the platform (a laboratory's own server). */
  offline: boolean;
  /**
   * The PLATFORM stopped the page (its free year over, say): Publish is refused until it runs it
   * again. Cloud only — a laboratory's own server is told when it publishes (the error says so).
   */
  held?: boolean;
  lab: { name: Localized; logo: string; phone: string; whatsapp: string; email: string };
  branches: { _id: string; name: Localized; address: string; phone: string; isActive: boolean }[];
  /** Every active test, for choosing the ones a `tests` section shows. */
  tests: LabSiteTest[];
}
