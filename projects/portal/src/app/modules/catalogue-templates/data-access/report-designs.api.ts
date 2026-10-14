import { Injectable } from '@angular/core';

import { AdminResource } from '../../../core/services/admin-resource';
import { TemplateReportDesignPayload, TemplateReportDesignRow } from './report-designs.models';

/**
 * The platform's report designs — the standard collection shape, under the
 * catalogue's permission module (`catalogue-templates:`).
 */
@Injectable({ providedIn: 'root' })
export class TemplateReportDesignsApi extends AdminResource<
  TemplateReportDesignRow,
  TemplateReportDesignPayload
> {
  static readonly PATH = 'catalogue-templates/report-designs';
  readonly path = TemplateReportDesignsApi.PATH;
}
