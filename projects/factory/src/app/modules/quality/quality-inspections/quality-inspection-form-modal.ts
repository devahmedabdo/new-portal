import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { QualityInspectionsApi } from '../data-access/quality.api';
import {
  QualityInspectionPayload,
  QualityInspectionRow,
} from '../data-access/quality.models';

interface InspectionModalData {
  value: string;
  /** Pre-selects the lot when a reel screen sends somebody here to test it. */
  lotId?: string;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Open an inspection sheet — **which reel, and when**.
 *
 * ## Why the readings are not here
 *
 * `createQualityInspectionSchema` makes `lines` OPTIONAL, and that is not an
 * oversight: a sheet is opened when a reel is pulled for testing, and the
 * readings arrive one instrument at a time over the next hour. A dialog that
 * demanded them all up front got a sheet keyed from a paper note afterwards —
 * which is the practice a quality module is bought to end.
 *
 * So this opens the sheet against a lot, and the readings, the grade and the
 * sign-off happen on the sheet's own page. See {@link QualityInspectionDetailsPage}.
 *
 * ## The bounds are never sent, here or there
 *
 * The server snapshots each parameter's limits onto the line as it stands at
 * the moment of writing. A client that could state them could judge a reel
 * against limits nobody set.
 *
 * ## Create only
 *
 * There is no `load`. A sheet is filled in, and a completed one read, on
 * `/quality/inspections/:id`.
 */
@Component({
  selector: 'app-quality-inspection-form-modal',
  templateUrl: './quality-inspection-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    Select,
    Option,
    Datepicker,
    Alert,
  ],
  providers: [
    provideFormStore<null, QualityInspectionRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const data = inject<InspectionModalData>(DIALOG_DATA);

        return fb.group({
          lotId: fb.control<ObjectId | null>(
            (data.lotId as ObjectId) ?? null,
            Validators.required,
          ),
          productionRunId: fb.control<ObjectId | null>(null),
          inspectedAt: fb.control(today()),
        });
      },
      submit: (value) => {
        const v = value as Record<string, unknown>;

        const body: QualityInspectionPayload = {
          lotId: v['lotId'] as ObjectId,
          productionRunId: (v['productionRunId'] as ObjectId) || undefined,
          inspectedAt: String(v['inspectedAt'] ?? '').trim() || undefined,
          // Deliberately empty: the readings are taken on the sheet's own page,
          // one instrument at a time.
          lines: [],
        };

        return inject(QualityInspectionsApi).create(body);
      },
      successToastKey: 'factory.qualityInspections.saved',
      embedded: true,
    }),
  ],
})
export class QualityInspectionFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    null,
    QualityInspectionRow
  >;
  protected readonly form = this.store.form;
}
