import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { patientCall } from '../../../core/http/patient-call';
import { ApiService } from '../../../core/services/api.service';
import {
  CodeSent,
  GeocodeAnswer,
  HomeVisitBooked,
  HomeVisitBooking,
  PatientAccessSettings,
  PatientAccessSettingsPatch,
  PatientLabContext,
  PatientLinkAnswer,
  PatientReportAnswer,
  PatientSession,
  PatientVisits,
  RevealedCode,
} from './patient-access.models';

const PATH = 'patient-access';

/**
 * The PATIENT's side of `/patient-access`. Every request is a `patientCall()`:
 * no staff token rides along, and errors come back without a toast for the
 * page to show beside its field.
 */
@Injectable({ providedIn: 'root' })
export class PatientAccessApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(ApiService).baseUrl}/${PATH}`;

  lab(code: string): Observable<PatientLabContext> {
    return this.http.get<PatientLabContext>(`${this.base}/labs/${encodeURIComponent(code)}`, { context: patientCall() });
  }

  requestCode(lab: string, phone: string): Observable<CodeSent> {
    return this.http.post<CodeSent>(`${this.base}/code`, { lab, phone }, { context: patientCall() });
  }

  signIn(lab: string, phone: string, code: string): Observable<PatientSession> {
    return this.http.post<PatientSession>(`${this.base}/sign-in`, { lab, phone, code }, { context: patientCall() });
  }

  byLink(token: string): Observable<PatientLinkAnswer> {
    return this.http.get<PatientLinkAnswer>(`${this.base}/links/${encodeURIComponent(token)}`, { context: patientCall() });
  }

  visits(token: string, range: { from: string | null; to: string | null }): Observable<PatientVisits> {
    let params = new HttpParams();
    if (range.from) params = params.set('from', range.from);
    if (range.to) params = params.set('to', range.to);
    return this.http.get<PatientVisits>(`${this.base}/me/visits`, { params, headers: bearer(token), context: patientCall() });
  }

  /** A home visit, booked. No token: anyone with the laboratory's page may ask; the laboratory calls back. */
  bookHomeVisit(booking: HomeVisitBooking): Observable<HomeVisitBooked> {
    return this.http.post<HomeVisitBooked>(`${this.base}/home-visits`, booking, { context: patientCall() });
  }

  /** The address at a point — asked of our server, which asks the map service (only the point is sent). */
  geocode(lat: number, lng: number, lang: 'ar' | 'en'): Observable<GeocodeAnswer> {
    const params = new HttpParams().set('lat', lat).set('lng', lng).set('lang', lang);
    return this.http.get<GeocodeAnswer>(`${this.base}/geocode`, { params, context: patientCall() });
  }

  report(token: string, visitId: string): Observable<PatientReportAnswer> {
    return this.http.get<PatientReportAnswer>(`${this.base}/me/visits/${visitId}/report`, {
      headers: bearer(token),
      context: patientCall(),
    });
  }
}

/** The LABORATORY's side — staff token, through the app's own transport. */
@Injectable({ providedIn: 'root' })
export class PatientAccessSettingsApi {
  private readonly api = inject(ApiService);

  settings(): Observable<PatientAccessSettings> {
    return this.api.get<PatientAccessSettings>(`${PATH}/settings`);
  }

  save(patch: PatientAccessSettingsPatch): Observable<PatientAccessSettings> {
    return this.api.patch<PatientAccessSettings>(`${PATH}/settings`, patch);
  }

  /** A visit's link, to copy and send by SMS or any other way. */
  visitLink(visitId: string): Observable<{ url: string }> {
    return this.api.get<{ url: string }>(`${PATH}/visits/${visitId}/link`);
  }

  /** The patient's sign-in code while valid, to read out by phone — the server records who saw it. */
  revealCode(patientId: string): Observable<RevealedCode> {
    return this.api.post<RevealedCode>(`${PATH}/patients/${patientId}/code`, {});
  }
}

function bearer(token: string): HttpHeaders {
  return new HttpHeaders({ Authorization: `Bearer ${token}` });
}
