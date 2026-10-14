import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { SaControl, Selection } from '@space/ui';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalService, ModalShell } from '@space/ui-modal';
import { map, of, tap } from 'rxjs';

import { ObjectId } from '../../core/models/lis.models';
import { InstrumentConnectorsApi } from './data-access/instruments.api';
import { ConnectorRow } from './data-access/instruments.models';
import { ConnectorKeyModal } from './connector-key-modal';

interface ConnectorModalData {
  value: string;
}

/**
 * Create / rename a connector. Creating one answers its key, which opens in a
 * modal of its own the moment it is saved — the only time it is readable.
 */
@Component({
  selector: 'app-connector-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl, Selection],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="isNew ? t('lis.instruments.connector.add') : t('lis.instruments.connector.edit')" size="md" variant="top">
        <form appForm [formGroup]="form" class="grid gap-4">
          <sa-control formControlName="name" [required]="true" [label]="t('lis.instruments.connector.name')"
            [hint]="t('lis.instruments.connector.nameHint')"></sa-control>
          <sa-control type="textarea" [rows]="2" formControlName="notes" [label]="t('lis.instruments.fields.notes')"></sa-control>
          @if (!isNew) {
            <sa-selection formControlName="isActive" type="switch">{{ t('lis.instruments.fields.isActive') }}</sa-selection>
          }
        </form>
        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<ConnectorRow | null, ConnectorRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.control('', Validators.required),
          notes: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<ConnectorModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(InstrumentConnectorsApi).get(value);
      },
      toForm: (row) =>
        row
          ? { id: row._id, name: row.name, notes: row.notes ?? '', isActive: row.isActive !== false }
          : { id: null, name: '', notes: '', isActive: true },
      submit: (value) => {
        const v = value as { id: ObjectId | null; name: string; notes: string; isActive: boolean };
        const api = inject(InstrumentConnectorsApi);
        const modals = inject(ModalService);
        const body = { name: v.name.trim(), notes: v.notes.trim() || null };
        if (v.id) return api.update(v.id, { ...body, isActive: v.isActive });
        return api.createWithKey(body).pipe(
          tap((created) => modals.open(ConnectorKeyModal, { data: { name: created.connector.name, key: created.key } }, 'top')),
          map((created) => created.connector),
        );
      },
      successToastKey: 'lis.instruments.connector.saved',
      embedded: true,
    }),
  ],
})
export class ConnectorFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<ConnectorRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ConnectorModalData>(DIALOG_DATA).value === 'new';
}
