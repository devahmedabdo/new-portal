import { Injectable } from '@angular/core';

import { AdminResource } from '../../../core/services/admin-resource';
import { TemplateLetterheadPayload, TemplateLetterheadRow } from './letterheads.models';

/**
 * The platform's letterhead library — the standard collection shape, under the
 * catalogue's permission module (`catalogue-templates:`).
 *
 * A delete is refused with `dependencyExists` while any report design still
 * points at the letterhead; the screen says so rather than retrying.
 */
@Injectable({ providedIn: 'root' })
export class TemplateLetterheadsApi extends AdminResource<
  TemplateLetterheadRow,
  TemplateLetterheadPayload
> {
  static readonly PATH = 'catalogue-templates/letterheads';
  readonly path = TemplateLetterheadsApi.PATH;
}
