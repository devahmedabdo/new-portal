import { offlinePriceText, PlanRow } from '../../plans/data-access/plans.models';
import { LicenceEdition } from '../data-access/tenants.models';

/**
 * What the licence form offers at its top: ready-made terms, which a pick fills
 * in and the operator may still change before issuing.
 *
 * The offline PACKAGES are real packages (Packages → «أوفلاين», `hosting:
 * 'offline'`, 2026-11-27) — their price, offer, edition and PCs are edited
 * there, and {@link packageFromPlan} turns each into terms here. Until then
 * they were written into this file. Two entries are not packages and stay
 * here: the 14-day trial, and the re-issue for a laboratory that did not renew
 * its Space Link subscription — everything, WhatsApp too (never a subscription,
 * the owner 2026-12-04), but Space Link.
 *
 * `maxDevices` counts the PCs PAIRED with the laboratory's server, the server
 * itself not among them: two PCs in all is one paired.
 */
export interface OfflinePackage {
  id: string;
  name: { ar: string; en: string };
  /** What it costs, in words, for the operator saying it to the customer. */
  price: { ar: string; en: string };
  edition?: LicenceEdition;
  maxDevices?: number | null;
  /** The licence's users and branches; absent: the form's own are kept. */
  users?: number | null;
  branches?: number | null;
  /** A licence with no end — every package but the trial. */
  noEnd?: boolean;
  /** A trial: ends this many days from today. */
  days?: number;
  /** Every feature, Space Link off: its yearly subscription was not renewed. Keeps the licence's edition and PCs. */
  withoutSpaceLink?: boolean;
}

/** An offline package as licence terms: its edition and PCs, its users and branches, no end. */
export function packageFromPlan(plan: PlanRow): OfflinePackage {
  const edition = plan.licenceEdition ?? 'offline-host';
  return {
    id: `plan:${plan.code}`,
    name: { ar: plan.name.ar, en: plan.name.en },
    price: offlinePriceText(plan),
    edition,
    maxDevices: edition === 'offline-host' ? (plan.maxDevices ?? null) : null,
    users: plan.limits?.users ?? null,
    branches: plan.limits?.branches ?? null,
    noEnd: true,
  };
}

/** The two that are not packages: a trial, and the re-issue after the yearly plan ended. */
export const LICENCE_PRESETS: readonly OfflinePackage[] = [
  {
    id: 'trial',
    name: { ar: 'تجربة أوفلاين — 14 يوم', en: 'Offline trial — 14 days' },
    price: { ar: 'مجانًا. ينتهي الترخيص بعد 14 يومًا، ويصدر ترخيص الباقة بعد الشراء على نفس السيرفر.', en: 'Free. The licence ends after 14 days; the package’s licence is issued after purchase, for the same server.' },
    edition: 'offline-host',
    maxDevices: 2,
    noEnd: false,
    days: 14,
  },
  {
    id: 'no-space-link',
    name: { ar: 'بعد انتهاء اشتراك سبيس لينك (بدون الدخول من بعيد)', en: 'After the Space Link subscription ended (no remote access)' },
    price: {
      ar: 'لمعمل لم يجدد اشتراك سبيس لينك: كل البرنامج يبقى كما هو، وواتساب كمان؛ يقف فقط الدخول من الموبايل والفروع. يُصدر على نفس الأجهزة.',
      en: 'For a laboratory that did not renew Space Link: the whole program stays, WhatsApp too; only reaching it from phones and branches stops. Issued for the same PCs.',
    },
    noEnd: true,
    withoutSpaceLink: true,
  },
];


/** `YYYY-MM-DD`, `days` from today. */
export const daysAhead = (days: number, today = new Date()) => {
  const end = new Date(today.getTime() + days * 24 * 3600 * 1000);
  return end.toISOString().slice(0, 10);
};
