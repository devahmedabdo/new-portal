/**
 * Home visits patients book online — the lab API's `/home-visits` (contract:
 * `apps/lab/src/modules/home-visits/FRONTEND.md`). A REQUEST: nothing in it is
 * a patient record until reception calls the number and registers the visit.
 */

export type HomeVisitStatus = 'new' | 'confirmed' | 'done' | 'cancelled';
export const HOME_VISIT_STATUSES: readonly HomeVisitStatus[] = ['new', 'confirmed', 'done', 'cancelled'];

export type HomeVisitPeriod = 'morning' | 'afternoon' | 'evening';

export interface HomeVisitAddress {
  line: string;
  area: string;
  building: string;
  floor: string;
  apartment: string;
  landmark: string;
}

/** One row of `GET /home-visits`, and `GET /home-visits/:id`. */
export interface HomeVisitRow {
  _id: string;
  /** What the patient quotes on the phone. */
  ref: string;
  name: string;
  /** As the patient typed it — what to dial. */
  phone: string;
  /** Digits only, with the country code — for a WhatsApp link. */
  waNumber: string | null;
  persons: number;
  address: HomeVisitAddress;
  location?: { lat: number; lng: number; accuracy?: number | null } | null;
  /** `yyyy-MM-dd` */
  preferredDate: string;
  preferredPeriod: HomeVisitPeriod;
  tests: string;
  notes: string;
  hasPrescription: boolean;
  /** When the photo is deleted by itself: 60 days after booking, or 30 after the request closed. */
  prescriptionUntil?: string | null;
  /** The language the patient booked in — the one to call back in. */
  lang: string;
  /** Never `status` — that is soft-delete on the server. */
  requestStatus: HomeVisitStatus;
  scheduledAt?: string | null;
  staffNote: string;
  handledBy?: { name?: { ar: string; en: string }; username?: string } | string | null;
  handledAt?: string | null;
  createdAt: string;
  /**
   * The laboratory's patients registered on this number (one request only, not
   * the list): empty = a number new to the laboratory. Matched however
   * reception typed the number — the results sign-in's rule.
   */
  patients?: { _id: string; name: string; code: string }[];
}

export interface HomeVisitUpdate {
  requestStatus?: HomeVisitStatus;
  /** An instant (ISO), or null to clear it. */
  scheduledAt?: string | null;
  staffNote?: string;
}

/** `GET /home-visits/settings` */
export interface HomeVisitSettings {
  /** False on a laboratory's own server: patients cannot reach it. */
  available: boolean;
  enabled: boolean;
  fee: number | null;
  note: string;
  /** The laboratory's own currency, for the fee field. */
  money: { ar: string; en: string };
  /** Where patients book — the laboratory's page, a poster, a message. */
  bookingUrl: string | null;
}

export type HomeVisitSettingsPatch = Partial<Pick<HomeVisitSettings, 'enabled' | 'fee' | 'note'>>;

/** The address on one line, as a driver reads it: street, area, building, floor, flat, landmark. */
export function addressText(address: HomeVisitAddress | null | undefined, labels: { building: string; floor: string; apartment: string }): string {
  if (!address) return '';
  const parts = [
    address.line,
    address.area,
    address.building && `${labels.building} ${address.building}`,
    address.floor && `${labels.floor} ${address.floor}`,
    address.apartment && `${labels.apartment} ${address.apartment}`,
  ].filter((part) => !!part && String(part).trim());
  return parts.join('، ');
}
