import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Datepicker, Option, SaControl, Select, Tags } from '@space-ui/ui';
import { of } from 'rxjs';

import { AlertsApi } from '../data-access/settings.api';
import { ALERT_SYSTEM, ALERT_TYPE, AlertPayload, AlertRow, EMPTY_LOCALIZED } from '../data-access/settings.models';

interface AlertModalData {
  value: 'new' | AlertRow;
}

/**
 * Create / edit a broadcast alert.
 *
 * `service_codes` targets specific tenants; leaving it empty broadcasts to
 * everyone, which is why it is a free tag input rather than a picker — the
 * codes are typed from a support conversation, not browsed.
 */
@Component({
  selector: 'app-alert-form-modal',
  templateUrl: './alert-form-modal.html',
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
    Datepicker,
    Tags,
  ],
  providers: [
    provideFormStore<AlertRow | null, AlertRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          title: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          description: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          system: fb.control<number | null>(null, Validators.required),
          type: fb.control<number | null>(null, Validators.required),
          published_at: fb.control<string | null>(null),
          service_codes: fb.control<string[]>([]),
        });
      },
      load: () => {
        const { value } = inject<AlertModalData>(DIALOG_DATA);
        return of(value === 'new' ? null : value);
      },
      toForm: (row) => ({
        title: row?.title ?? { ...EMPTY_LOCALIZED },
        description: row?.description ?? { ...EMPTY_LOCALIZED },
        system: row?.system != null ? Number(row.system) : null,
        type: row?.type != null ? Number(row.type) : null,
        published_at: row?.published_at ?? null,
        service_codes: row?.service_codes ?? [],
      }),
      submit: (value) => {
        const body = value as AlertPayload;
        const { value: target } = inject<AlertModalData>(DIALOG_DATA);
        const api = inject(AlertsApi);
        return target === 'new' ? api.create(body) : api.update(target.id, body);
      },
      successToastKey: 'hd.settings.alerts.saved',
      embedded: true,
    }),
  ],
})
export class AlertFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<AlertRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<AlertModalData>(DIALOG_DATA).value === 'new';

  protected readonly systems = Object.values(ALERT_SYSTEM);
  protected readonly types = Object.values(ALERT_TYPE);

  private readonly dialogRef = inject(DialogRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => this.dialogRef.close(true));
  }
}
