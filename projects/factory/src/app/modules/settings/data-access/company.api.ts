import { HttpContext, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { FORM_SUBMIT } from '../../../core/http/form-submit.token';
import { ApiService } from '../../../core/services/api.service';
import { CompanyProfile, CompanyProfilePayload } from './company.models';

/**
 * `apps/erp/src/modules/company` — one document, so no `:id` anywhere.
 *
 * Not an `ErpResource`: a singleton is read and edited, never created, listed
 * or deleted. The first `GET` creates it, so the screen never has a
 * "not configured yet" branch of its own — the same shape as
 * `AccountingSettingsApi`.
 */
@Injectable({ providedIn: 'root' })
export class CompanyProfileApi {
  static readonly PATH = 'company-profile';

  private readonly api = inject(ApiService);
  private readonly path = CompanyProfileApi.PATH;

  /**
   * The profile. **Needs no permission** — deliberately, on the server.
   *
   * The letterhead appears on every document anybody prints, so gating the read
   * would silently strip the seller's name and tax number from the invoices of
   * whoever happened to hold a narrower role. Only the writes below are gated.
   */
  current(): Observable<CompanyProfile> {
    return this.api.get<CompanyProfile>(this.path);
  }

  /**
   * Needs `erp_company_profile:update`.
   *
   * Marked `FORM_SUBMIT`, which `ErpResource` does for every form write and
   * this bespoke singleton client was missing. Without it the interceptor
   * TOASTS a 422 — so a rejected field was announced twice, once as a red
   * toast and once under the input, and the toast is the one that says nothing
   * about which box to fix.
   */
  update(payload: CompanyProfilePayload): Observable<CompanyProfile> {
    return this.api.patch<CompanyProfile>(
      this.path,
      payload,
      new HttpContext().set(FORM_SUBMIT, true),
    );
  }

  /**
   * Replaces the logo and returns the profile.
   *
   * `multipart/form-data` under the field name `file`, with the `Content-Type`
   * left to the browser: setting it by hand omits the multipart boundary and
   * the server then reads no file at all.
   */
  uploadLogo(file: File): Observable<CompanyProfile> {
    const body = new FormData();
    body.append('file', file);
    return this.api.post<CompanyProfile>(`${this.path}/logo`, body);
  }

  /**
   * The logo as a BLOB.
   *
   * Never an `img` src: the endpoint is authenticated, so a bare URL in a tag
   * would arrive with no bearer token — and it is served as an attachment
   * rather than inline, because rendering uploaded bytes in the app's own
   * origin is how a stored-XSS lands. Fetch it, `URL.createObjectURL` it, and
   * revoke that url when it is replaced.
   *
   * `4xx` when there is no logo, which is the ordinary case on a fresh
   * installation. Read `logo` off the profile first rather than probing this.
   */
  downloadLogo(): Observable<HttpResponse<Blob>> {
    return this.api.download(`${this.path}/logo`);
  }

  /** Removes the logo, keeping everything else. */
  deleteLogo(): Observable<CompanyProfile> {
    return this.api.delete<CompanyProfile>(`${this.path}/logo`);
  }
}
