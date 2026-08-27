import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { LisResource } from '../../../core/services/lis-resource';
import { ApiService } from '../../../core/services/api.service';
import { ObjectId } from '../../../core/models/lis.models';
import {
  ReportTemplatePayload,
  ReportTemplateRow,
  VisitReport,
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
   * @param printMode true when printing onto pre-printed letterhead (hides
   * header and footer); false renders everything, for screen and PDF export.
   */
  visitReport(visitId: ObjectId, printMode = false): Observable<VisitReport> {
    const query = printMode ? '?printMode=true' : '';
    return this.api.get<VisitReport>(`${ReportsApi.PATH}/visits/${visitId}${query}`);
  }
}
