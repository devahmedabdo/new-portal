import { DIALOG_DATA } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select, Selection, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { DowntimeReasonsApi } from '../data-access/maintenance.api';
import {
  DowntimeReasonPayload,
  DowntimeReasonRow,
} from '../data-access/maintenance.models';

interface ReasonModalData {
  value: string;
}

/**
 * Create or edit a downtime reason.
 *
 * ## The `isPlanned` switch states its consequence, rather than presenting it
 * ## as a preference
 *
 * It decides whether every stoppage for this reason leaves the availability
 * denominator or is charged against the machine — and it applies retroactively,
 * because the flag lives on the reason rather than being snapshotted onto each
 * event. Somebody turning it on is restating what a whole class of past
 * stoppages meant.
 *
 * That is deliberate and it is the opposite of phase 5's snapshot rule: a mill
 * that realises it has been classifying changeovers wrongly WANTS its history
 * corrected, because the classification is a statement about what the reason
 * means rather than a measurement taken at a moment. Snapshotting it would mean
 * re-keying a year of stoppages to fix one wrong flag.
 *
 * So the alert says so, on edit only — on a new reason there is no history to
 * restate.
 */
@Component({
  selector: 'app-downtime-reason-form-modal',
  templateUrl: './downtime-reason-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Selection,
    Alert,
    StatusChanger,
  ],
  providers: [
    provideFormStore<DowntimeReasonRow | null, DowntimeReasonRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          category: fb.control('other'),
          isPlanned: fb.control(false),
          suggestsMaintenance: fb.control(false),
          description: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<ReasonModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(DowntimeReasonsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              category: row.category,
              isPlanned: row.isPlanned,
              suggestsMaintenance: row.suggestsMaintenance,
              description: row.description ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              category: 'other',
              // False by default, matching the server: an unclassified stoppage
              // is an unexplained one, and flattering the numbers by default is
              // the wrong direction for a measurement meant to find problems.
              isPlanned: false,
              suggestsMaintenance: false,
              description: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(DowntimeReasonsApi);

        const body: DowntimeReasonPayload = {
          name: v.name,
          category: v.category,
          isPlanned: Boolean(v.isPlanned),
          suggestsMaintenance: Boolean(v.suggestsMaintenance),
          description: String(v.description ?? '').trim(),
          isActive: Boolean(v.isActive),
        };

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.downtimeReasons.saved',
      embedded: true,
    }),
  ],
})
export class DowntimeReasonFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    DowntimeReasonRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ReasonModalData>(DIALOG_DATA).value === 'new';

  private readonly api = inject(DowntimeReasonsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly categories = signal<string[]>([]);

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.categories.set(enums.categories ?? []));
  }
}
