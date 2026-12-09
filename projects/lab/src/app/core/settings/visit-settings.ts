import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, finalize, map, of, shareReplay, tap } from 'rxjs';

import { ApiService } from '../services/api.service';

/**
 * How the laboratory runs its visits — `GET /visit-settings` (lab API
 * `modules/labs/visit-settings`, see its FRONTEND.md). Every switch starts off,
 * which is how the laboratory worked before them.
 */
export interface VisitSettings {
  /** A result may be entered before its sample is collected. */
  resultsBeforeCollection: boolean;
  /** The report may print with results not approved yet (`?unverified=true`). */
  printBeforeApproval: boolean;
  /** Results may be sent on WhatsApp before they are approved. */
  whatsappBeforeApproval: boolean;
  /** No «collect» button: the server collects a visit's samples when it is saved. */
  hideCollect: boolean;
  /** No «approve» button: the server approves a result as a person saves it. */
  hideApprove: boolean;
  /** Print the job order when a new visit is saved. */
  printJobOrderOnSave: boolean;
  /** Print the client's invoice when a new visit is saved. */
  printInvoiceOnSave: boolean;
  /**
   * One tube per main section: tests of two sections never share a tube, though
   * they take the same one — a CBC and an HbA1c each get their own EDTA tube.
   */
  tubePerSection: boolean;
  /**
   * Amend an approved result without writing why: the entry form does not ask,
   * and the server takes a person's amendment with no reason.
   */
  amendWithoutReason: boolean;
  /** The client's invoice lists the tests without each one's price; the totals still print. */
  invoiceHidePrices: boolean;
}

export const NO_VISIT_SETTINGS: VisitSettings = {
  resultsBeforeCollection: false,
  printBeforeApproval: false,
  whatsappBeforeApproval: false,
  hideCollect: false,
  hideApprove: false,
  printJobOrderOnSave: false,
  printInvoiceOnSave: false,
  tubePerSection: false,
  amendWithoutReason: false,
  invoiceHidePrices: false,
};

/**
 * The laboratory's visit settings, read once and shared by every screen that
 * follows them — the visit workspace, the report, WhatsApp, the visit form.
 *
 * Until the answer arrives every switch reads off, and an answer that never
 * comes (a server from before them: `404`) leaves them off: the screens behave
 * as they always did, never as a laboratory did not choose.
 */
@Injectable({ providedIn: 'root' })
export class VisitSettingsService {
  private readonly api = inject(ApiService);
  private readonly state = signal<VisitSettings>(NO_VISIT_SETTINGS);
  /** Asked at least once — answered or not. `reload()` asks again. */
  private asked = false;
  private inflight: Observable<VisitSettings> | null = null;

  /** The switches, for a template or a computed; the first read asks the server. */
  settings(): VisitSettings {
    if (!this.asked) this.request().subscribe();
    return this.state();
  }

  /**
   * The switches once known — for a screen whose FIRST request depends on them
   * (the report: with unapproved results or without). Answers at once when
   * they are; never fails (unreadable reads as every switch off).
   */
  whenLoaded(): Observable<VisitSettings> {
    return this.asked && !this.inflight ? of(this.state()) : this.request();
  }

  /** Ask again — the settings page, opened after another PC may have changed them. */
  reload(): void {
    this.asked = false;
    this.request().subscribe();
  }

  /** Change some switches (`lab-profile:update`); every screen follows at once. */
  save(patch: Partial<VisitSettings>): Observable<VisitSettings> {
    return this.api.patch<VisitSettings>('visit-settings', patch).pipe(
      map((settings) => ({ ...NO_VISIT_SETTINGS, ...settings })),
      tap((settings) => this.state.set(settings)),
    );
  }

  private request(): Observable<VisitSettings> {
    this.asked = true;
    this.inflight ??= this.api.get<VisitSettings>('visit-settings').pipe(
      map((settings) => ({ ...NO_VISIT_SETTINGS, ...settings })),
      tap((settings) => this.state.set(settings)),
      catchError(() => of(this.state())),
      finalize(() => (this.inflight = null)),
      shareReplay(1),
    );
    return this.inflight;
  }
}
