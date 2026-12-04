import { Injectable, inject } from '@angular/core';
import type { Letterhead, VisitReport } from '@lab-shared/reports';
import { Observable } from 'rxjs';

import { ObjectId } from '../../../core/models/lis.models';
import { ApiService } from '../../../core/services/api.service';
import { LisResource } from '../../../core/services/lis-resource';
import {
  ImportDesignPayload,
  LabLetterhead,
  LetterheadLibraryItem,
  ReportDesignLibraryItem,
  ReportTemplatePayload,
  ReportTemplateRow,
} from './reports.models';

/** Report templates — how printed result reports look (API guide section 5.8). */
@Injectable({ providedIn: 'root' })
export class ReportTemplatesApi extends LisResource<
  ReportTemplateRow,
  ReportTemplatePayload
> {
  static readonly PATH = 'report-templates';
  readonly path = ReportTemplatesApi.PATH;

  setDefault(id: ObjectId): Observable<ReportTemplateRow> {
    return this.api.patch<ReportTemplateRow>(`${this.path}/${id}/set-default`, {});
  }

  /** Bind a test to this template, overriding the default for that test. */
  addTest(id: ObjectId, testId: ObjectId): Observable<ReportTemplateRow> {
    return this.api.post<ReportTemplateRow>(`${this.path}/${id}/tests`, { testId });
  }

  removeTest(id: ObjectId, testId: ObjectId): Observable<unknown> {
    return this.api.delete(`${this.path}/${id}/tests/${testId}`);
  }

  /** The lab's letterhead: saved, or derived from its default template until it saves one. */
  letterhead(): Observable<LabLetterhead> {
    return this.api.get<LabLetterhead>(`${this.path}/letterhead`);
  }

  /**
   * Replaces the lab's letterhead — every template prints the new one — and the
   * report language, when sent.
   */
  saveLetterhead(letterhead: Letterhead & Pick<LabLetterhead, 'language'>): Observable<LabLetterhead> {
    return this.api.put<LabLetterhead>(`${this.path}/letterhead`, letterhead);
  }

  /** The designs the platform prepared, each with how many templates this lab made from it. */
  library(): Observable<ReportDesignLibraryItem[]> {
    return this.api.get<ReportDesignLibraryItem[]>(`${this.path}/library`);
  }

  /** Makes a new template of this lab from a platform design. */
  importDesign(designId: ObjectId, payload: ImportDesignPayload): Observable<ReportTemplateRow> {
    return this.api.post<ReportTemplateRow>(`${this.path}/library/${designId}/import`, payload);
  }

  /** The platform's ready letterheads, offered without a design attached. */
  letterheadLibrary(): Observable<LetterheadLibraryItem[]> {
    return this.api.get<LetterheadLibraryItem[]>(`${this.path}/letterhead-library`);
  }

  /**
   * Copies one platform letterhead onto this lab's, REPLACING it — every
   * template prints the new one. Answers the lab's letterhead exactly as
   * `GET /letterhead` would, so the page can show the result without reloading.
   */
  importLetterhead(letterheadId: ObjectId): Observable<LabLetterhead> {
    return this.api.post<LabLetterhead>(`${this.path}/letterhead-library/${letterheadId}/import`, {});
  }
}

/**
 * The assembled visit report (API guide section 5.9). Rendering and printing
 * happen client-side — the API only assembles the data.
 */
@Injectable({ providedIn: 'root' })
export class ReportsApi {
  private readonly api = inject(ApiService);

  static readonly PATH = 'reports';

  /**
   * One visit's verified results, each test with its resolved template, the lab
   * profile and the letterhead. What hides when printing is the template's
   * `print` block — the old `printMode` query flag is no longer sent.
   */
  visitReport(
    visitId: ObjectId,
    previous = 0,
    preliminary: ObjectId | null = null,
    unverified = false,
  ): Observable<VisitReport> {
    // `previous`: how many of the patient's earlier results each analysis carries.
    // `preliminary`: a culture still on the bench, reported from its readings alone.
    // `unverified`: entered results not approved yet too — honoured only where the
    // laboratory's visit settings allow printing or sending before approval.
    const params = new URLSearchParams();
    if (preliminary) params.set('preliminary', String(preliminary));
    else if (previous > 0) params.set('previous', String(previous));
    if (unverified) params.set('unverified', 'true');
    const query = params.toString() ? `?${params.toString()}` : '';
    return this.api.get<VisitReport>(`${ReportsApi.PATH}/visits/${visitId}${query}`);
  }
}
