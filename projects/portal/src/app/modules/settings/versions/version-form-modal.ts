import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Datepicker, Editor, SaControl } from '@space-ui/ui';
import { of } from 'rxjs';

import { AppVersionsApi } from '../data-access/settings.api';
import {
  AppVersionPayload,
  AppVersionRow,
} from '../data-access/settings.models';

interface VersionModalData {
  value: AppVersionRow;
}

/**
 * Push a new release to one client application.
 *
 * The release notes render inside the app's update sheet, so they are HTML and
 * are written in `<sa-editor>`. Each language gets its own writing direction —
 * the Arabic notes are RTL and the English ones LTR — because a field holds one
 * language, not a mix.
 *
 * The legacy form also collected an `update` channel (suggested / mandatory /
 * full rebuild) and disabled submit until it was set, but never put it in the
 * request body and never rendered a control for it. It is dropped rather than
 * carried forward as a field that does nothing.
 */
@Component({
  selector: 'app-version-form-modal',
  templateUrl: './version-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Datepicker,
    Editor,
  ],
  providers: [
    provideFormStore<AppVersionRow, AppVersionRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          version: fb.control('', Validators.required),
          content: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          must_at: fb.control<string | null>(null),
        });
      },
      load: () => of(inject<VersionModalData>(DIALOG_DATA).value),
      toForm: (row) => ({
        version: row?.version ?? '',
        // Seeded from the note the current version shipped with. The API
        // stores one HTML string per change, not a pair, so both editors start
        // from the same text — see the note on AppVersionChange.
        content: { ar: latestNote(row), en: latestNote(row) },
        must_at: row?.must_at ?? null,
      }),
      submit: (value) => {
        const { value: row } = inject<VersionModalData>(DIALOG_DATA);
        return inject(AppVersionsApi).update(row.uuid, value as AppVersionPayload);
      },
      successToastKey: 'hd.settings.versions.saved',
      embedded: true,
    }),
  ],
})
export class VersionFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<AppVersionRow, unknown>;
  protected readonly form = this.store.form;
  protected readonly app = inject<VersionModalData>(DIALOG_DATA).value;

  private readonly dialogRef = inject(DialogRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => this.dialogRef.close(true));
  }
}

/** The most recent release note, or an empty editor when there is none. */
function latestNote(row: AppVersionRow | null | undefined): string {
  return row?.changes?.[row.changes.length - 1]?.content ?? '';
}
