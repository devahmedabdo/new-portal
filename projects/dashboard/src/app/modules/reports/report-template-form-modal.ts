import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { SaControl, Selection, Tab, Tabs } from '@space-ui/ui';

import { LocalizedText, ObjectId } from '../../core/models/lis.models';
import { ReportTemplatesApi } from './data-access/reports.api';
import {
  ReportTemplatePayload,
  ReportTemplateRow,
  defaultTemplateConfig,
} from './data-access/reports.models';

interface TemplateModalData {
  value: string;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * Create / edit a report template (API guide section 5.8).
 *
 * Every sub-object has server defaults, so a create only needs a name; the
 * form still sends the whole config so what the user sees is what is stored.
 * All colours are `#RRGGBB` and validated as such before the round trip.
 */
@Component({
  selector: 'app-report-template-form-modal',
  templateUrl: './report-template-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Selection,
    Tabs,
    Tab,
  ],
  providers: [
    provideFormStore<ReportTemplateRow | null, ReportTemplateRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const defaults = defaultTemplateConfig();
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          isDefault: fb.control(false),
          header: fb.group({
            show: fb.control(defaults.header.show),
            logoUrl: fb.control<string | null>(defaults.header.logoUrl ?? null),
            bgColor: fb.control(defaults.header.bgColor, Validators.pattern(HEX)),
            textColor: fb.control(defaults.header.textColor, Validators.pattern(HEX)),
            height: fb.control(defaults.header.height),
          }),
          footer: fb.group({
            show: fb.control(defaults.footer.show),
            bgColor: fb.control(defaults.footer.bgColor, Validators.pattern(HEX)),
            textColor: fb.control(defaults.footer.textColor, Validators.pattern(HEX)),
            height: fb.control(defaults.footer.height),
          }),
          body: fb.group({
            showReferenceRange: fb.control(defaults.body.showReferenceRange),
            showFlag: fb.control(defaults.body.showFlag),
            showMethod: fb.control(defaults.body.showMethod),
            showSampleType: fb.control(defaults.body.showSampleType),
            showPerformedBy: fb.control(defaults.body.showPerformedBy),
            showVerifiedBy: fb.control(defaults.body.showVerifiedBy),
            fontSize: fb.control(defaults.body.fontSize),
            headerBgColor: fb.control(defaults.body.headerBgColor, Validators.pattern(HEX)),
            headerTextColor: fb.control(defaults.body.headerTextColor, Validators.pattern(HEX)),
            altRowColor: fb.control(defaults.body.altRowColor, Validators.pattern(HEX)),
            criticalColor: fb.control(defaults.body.criticalColor, Validators.pattern(HEX)),
          }),
        });
      },
      load: () => {
        const { value } = inject<TemplateModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(ReportTemplatesApi).get(value);
      },
      toForm: (row) => {
        const defaults = defaultTemplateConfig();
        if (!row) {
          return {
            id: null,
            name: { ar: '', en: '' },
            isDefault: false,
            header: defaults.header,
            footer: defaults.footer,
            body: defaults.body,
          };
        }
        return {
          id: row._id,
          name: row.name,
          isDefault: row.isDefault,
          header: { ...defaults.header, ...row.header },
          footer: { ...defaults.footer, ...row.footer },
          body: { ...defaults.body, ...row.body },
        };
      },
      submit: (value) => {
        const v = value as {
          id: ObjectId | null;
          name: LocalizedText;
          isDefault: boolean;
          header: ReportTemplatePayload['header'];
          footer: ReportTemplatePayload['footer'];
          body: ReportTemplatePayload['body'];
        };
        const api = inject(ReportTemplatesApi);
        const body: ReportTemplatePayload = {
          name: v.name,
          isDefault: v.isDefault,
          header: v.header,
          footer: v.footer,
          body: v.body,
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.reportTemplates.saved',
      embedded: true,
    }),
  ],
})
export class ReportTemplateFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    ReportTemplateRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<TemplateModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close());
  }
}
