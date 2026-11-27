import { Injectable, computed, signal } from '@angular/core';

import type { PatientSession } from './patient-access.models';

/** Its own key: a patient's session never mixes with a staff session on the same browser. */
export const PATIENT_SESSION_KEY = 'space-patient-session';

/** Whether a stored session can still be used — with a minute to spare, so a request does not die in flight. */
export function sessionUsable(session: Pick<PatientSession, 'expiresAt'> | null, now = Date.now()): boolean {
  if (!session) return false;
  const expires = new Date(session.expiresAt).getTime();
  return Number.isFinite(expires) && expires - 60_000 > now;
}

/**
 * The patient signed in on this device — a token of a week, the laboratory it
 * belongs to, and whose records it reads. Kept in `localStorage`, apart from
 * the staff session, and dropped as soon as it has expired.
 */
@Injectable({ providedIn: 'root' })
export class PatientSessionStore {
  private readonly state = signal<PatientSession | null>(this.read());

  readonly session = computed(() => {
    const session = this.state();
    return sessionUsable(session) ? session : null;
  });

  set(session: PatientSession): void {
    this.state.set(session);
    try {
      localStorage.setItem(PATIENT_SESSION_KEY, JSON.stringify(session));
    } catch {
      // A private window may refuse storage: the session still lasts the tab.
    }
  }

  clear(): void {
    this.state.set(null);
    try {
      localStorage.removeItem(PATIENT_SESSION_KEY);
    } catch {
      /* nothing kept */
    }
  }

  private read(): PatientSession | null {
    try {
      const raw = localStorage.getItem(PATIENT_SESSION_KEY);
      const session = raw ? (JSON.parse(raw) as PatientSession) : null;
      if (session && sessionUsable(session) && session.access_token && session.lab?.code) return session;
      if (raw) localStorage.removeItem(PATIENT_SESSION_KEY);
    } catch {
      /* unreadable: as if none */
    }
    return null;
  }
}
