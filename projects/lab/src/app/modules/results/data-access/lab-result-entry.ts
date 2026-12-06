import { ExistingProvider, Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { PermissionsService } from '@space/core-permissions';
import {
  RESULT_ENTRY_BACKEND,
  ResultEntryBackend,
  ResultEntryItem,
  ResultImagesBackend,
  ResultPayload,
} from '@lab-shared/results';

import { ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { VisitSettingsService } from '../../../core/settings/visit-settings';
import { MicrobiologyApi } from '../../microbiology/data-access/microbiology.api';
import { ResultsApi } from './results.api';

/**
 * The result entry form's backend in the laboratory: a real visit item, read
 * and saved through the lab API (`/results/visit-items/:id/…`), with the
 * patient's earlier results, the pictures on a result, and the visit's report
 * to print them on.
 *
 * The form itself is `ResultEntryModal` in `@lab-shared/results`, which the
 * portal opens too, over a sample patient.
 */
@Injectable({ providedIn: 'root' })
export class LabResultEntryBackend implements ResultEntryBackend {
  private readonly results = inject(ResultsApi);
  private readonly microbiology = inject(MicrobiologyApi);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionsService);
  private readonly visitSettings = inject(VisitSettingsService);

  sheet(itemId: ObjectId) {
    return this.results.sheet(itemId);
  }

  enter(itemId: ObjectId, payload: ResultPayload) {
    return this.results.enter(itemId, payload);
  }

  previous(itemId: ObjectId) {
    return this.results.previous(itemId);
  }

  /** Not where the laboratory amends an approved result without a reason (its visit settings). */
  asksAmendmentReason(): boolean {
    return !this.visitSettings.settings().amendWithoutReason;
  }

  microbiologyLists() {
    return this.microbiology.lists();
  }

  readonly images: ResultImagesBackend = {
    bytes: (resultId, imageId) => this.results.imageBytes(resultId, imageId),
    add: (resultId, file, name, caption) => this.results.addImage(resultId, file, name, caption),
    remove: (resultId, imageId) => this.results.removeImage(resultId, imageId),
  };

  readonly printWithPrevious = {
    allowed: () => this.permissions.has(PERM.labReportsView),
    /** The visit's report, with the earlier results printed under each analysis. */
    open: (item: ResultEntryItem) => {
      void this.router.navigate(['/reports/visits', item.visit], { queryParams: { previous: 1 } });
    },
  };
}

/**
 * The lab app's result entry: `ResultEntryModal` over the lab API.
 *
 * Given where the form is OPENED — `modals.open(ResultEntryModal, { data: { item },
 * providers: [provideLabResultEntry()] })` — rather than in `app.config.ts`: a root
 * provider would import `@lab-shared/results` into the first download, the form and
 * everything it draws with it (some 200 kB, past the initial budget), for a screen
 * reached only from the lazily loaded visits and cultures pages.
 */
export function provideLabResultEntry(): ExistingProvider {
  return { provide: RESULT_ENTRY_BACKEND, useExisting: LabResultEntryBackend };
}
