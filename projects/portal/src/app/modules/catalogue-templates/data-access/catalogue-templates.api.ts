import { inject, Injectable } from '@angular/core';
import { MicrobiologyLists, ResultSheet } from '@lab-shared/results';
import { Observable } from 'rxjs';

import { ObjectId } from '../../../core/models/admin.models';
import { AdminResource } from '../../../core/services/admin-resource';
import { ApiService } from '../../../core/services/api.service';
import { SamplePatient, samplePatientQuery } from '../tests/try-entry/sample-patient';
import {
  CatalogueImportPayload,
  CatalogueImportSummary,
  CatalogueStatus,
  TemplateCategoryPayload,
  TemplateCategoryRow,
  TemplateMasterParameterPayload,
  TemplateMasterParameterRow,
  TemplateParameter,
  TemplateParameterUsage,
  TemplateProfilePayload,
  TemplateProfileRow,
  TemplateTestParameterLink,
  TemplateTestParameterRow,
  TemplateTestPayload,
  TemplateTestRow,
  TemplateTestUpdatePayload,
} from './catalogue-templates.models';

/**
 * `apps/admin/src/modules/catalogue-templates` — the platform's own catalogue.
 *
 * Three resources under one path and one permission prefix
 * (`catalogue-templates:`): they are edited together, and there is no meaningful
 * operator who may edit a test but not the category it sits in.
 *
 * Each extends `AdminResource` because each really is the standard collection
 * shape: list, lookup, deleted rows, restore and delete for good.
 */
@Injectable({ providedIn: 'root' })
export class TemplateCategoriesApi extends AdminResource<
  TemplateCategoryRow,
  TemplateCategoryPayload
> {
  static readonly PATH = 'catalogue-templates/categories';
  readonly path = TemplateCategoriesApi.PATH;
}

@Injectable({ providedIn: 'root' })
export class TemplateProfilesApi extends AdminResource<
  TemplateProfileRow,
  TemplateProfilePayload
> {
  static readonly PATH = 'catalogue-templates/profiles';
  readonly path = TemplateProfilesApi.PATH;
}

/**
 * The master parameters — every measurable thing, defined once for the
 * platform, independent of the analyses that measure it.
 *
 * Not a soft-delete collection: a master is only ever removed while nothing
 * links it (the server answers 400 `parameterInUse` otherwise), so `remove` is
 * a real delete and there is no `/deleted` listing or restore to call.
 */
@Injectable({ providedIn: 'root' })
export class TemplateParametersApi extends AdminResource<
  TemplateMasterParameterRow,
  TemplateMasterParameterPayload
> {
  static readonly PATH = 'catalogue-templates/parameters';
  readonly path = TemplateParametersApi.PATH;

  /**
   * Which template analyses link it. Worth showing BEFORE an edit, not only
   * before a delete: a changed interval reaches every one of them, and every
   * laboratory that imports them afterwards.
   */
  usage(id: ObjectId): Observable<TemplateParameterUsage> {
    return this.api.get<TemplateParameterUsage>(`${this.path}/${id}/usage`);
  }

  override deleted(): never {
    throw new Error('catalogue-templates/parameters has no /deleted endpoint');
  }

  override restore(): never {
    throw new Error('catalogue-templates/parameters are deleted outright, not restored');
  }
}

@Injectable({ providedIn: 'root' })
export class TemplateTestsApi extends AdminResource<TemplateTestRow, TemplateTestPayload> {
  static readonly PATH = 'catalogue-templates/tests';
  readonly path = TemplateTestsApi.PATH;

  /**
   * `parameters` is create-only: `PATCH` strips it, deliberately, so a test's
   * parameter list cannot be replaced wholesale by an ordinary edit. Use the
   * link calls below instead.
   */
  override update(id: ObjectId, payload: TemplateTestUpdatePayload): Observable<TemplateTestRow> {
    return this.api.patch<TemplateTestRow>(`${this.path}/${id}`, payload);
  }

  /** The analysis's columns — each link composed with its master definition. */
  parameters(id: ObjectId): Observable<TemplateTestParameterRow[]> {
    return this.api.get<TemplateTestParameterRow[]>(`${this.path}/${id}/parameters`);
  }

  /**
   * Links a master parameter to the analysis, or updates the link if it is
   * already there — order, required, visible, label. Returns the new column list.
   */
  attachParameter(
    id: ObjectId,
    link: TemplateTestParameterLink,
  ): Observable<TemplateTestParameterRow[]> {
    return this.api.patch<TemplateTestParameterRow[]>(`${this.path}/${id}/parameters`, link);
  }

  /**
   * @deprecated The pre-split inline payload. The server now upserts the MASTER
   * by code and links it, so this no longer mints a per-test copy — but new
   * screens should create the master and `attachParameter` it.
   */
  setParameter(id: ObjectId, parameter: TemplateParameter): Observable<TemplateTestRow> {
    return this.api.patch<TemplateTestRow>(`${this.path}/${id}/parameters`, parameter);
  }

  /** One save for a whole reorder, by link id. */
  reorderParameters(id: ObjectId, order: ObjectId[]): Observable<TemplateTestParameterRow[]> {
    return this.api.patch<TemplateTestParameterRow[]>(`${this.path}/${id}/parameters/order`, {
      order,
    });
  }

  /**
   * Takes the parameter off this analysis, by master id or code. The master
   * stays — another analysis may measure it — and a lab that already imported
   * this test keeps its copy.
   */
  removeParameter(id: ObjectId, codeOrId: string): Observable<unknown> {
    return this.api.delete(`${this.path}/${id}/parameters/${encodeURIComponent(codeOrId)}`);
  }

  /**
   * The analysis's result entry form for a SAMPLE patient — the laboratory's own
   * sheet, built from this catalogue, with each interval chosen for that patient
   * by the laboratory's rule. For trying the form (`ResultEntryModal`) while the
   * catalogue is improved; it stores nothing.
   */
  entrySheet(id: ObjectId, sample: SamplePatient): Observable<ResultSheet> {
    return this.api.get<ResultSheet>(`${this.path}/${id}/entry-sheet?${samplePatientQuery(sample)}`);
  }

  /** The standard organisms, antibiotics and panels — what a culture's trial form picks from. */
  microbiologyLists(): Observable<MicrobiologyLists> {
    return this.api.get<MicrobiologyLists>('catalogue-templates/microbiology');
  }
}

/**
 * Pushing the template into one laboratory.
 *
 * Lives on `/tenants/:id`, but is guarded on `catalogue-templates:import` rather
 * than on `tenants:*` — it writes catalogue rows, so it belongs to whoever
 * manages the catalogue, not to whoever may rename a lab.
 *
 * The import is ADDITIVE and never overwrites: rows the lab already has come
 * back as `skipped`. That is what makes an import button safe to leave enabled
 * permanently — an operator cannot silently reprice a laboratory that has been
 * running for a year by re-running it.
 */
@Injectable({ providedIn: 'root' })
export class TenantCatalogueApi {
  private readonly api = inject(ApiService);

  /** The template annotated with what this lab already holds. */
  status(tenantId: ObjectId): Observable<CatalogueStatus> {
    return this.api.get<CatalogueStatus>(`tenants/${tenantId}/catalogue`);
  }

  /** Takes exactly one of `all`, `categories` or `tests`. */
  import(tenantId: ObjectId, payload: CatalogueImportPayload): Observable<CatalogueImportSummary> {
    return this.api.post<CatalogueImportSummary>(`tenants/${tenantId}/catalogue/import`, payload);
  }
}
