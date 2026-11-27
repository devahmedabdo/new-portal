/**
 * Demo requests from the landing (spacea.dev «اطلب ديمو») —
 * `apps/admin/src/modules/site-leads` (FRONTEND.md there).
 */
export const LEAD_STATES = ['new', 'contacted', 'demo', 'won', 'lost'] as const;
export type LeadState = (typeof LEAD_STATES)[number];
export type LeadEdition = 'online' | 'offline' | 'unsure';

export interface SiteLeadRow {
  _id: string;
  name: string;
  lab: string;
  phone: string;
  city?: string;
  edition: LeadEdition;
  note?: string;
  source?: string;
  leadState: LeadState;
  followUp?: string;
  createdAt: string;
}

export interface SiteLeadSummary {
  new: number;
}
