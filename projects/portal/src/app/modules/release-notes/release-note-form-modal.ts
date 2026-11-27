import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injectable,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, FormGroup, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of, tap } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, Option, SaControl, Select } from '@space/ui';

import { LocalizedText, ObjectId } from '../../core/models/admin.models';
import { ReleaseNotesApi } from './data-access/release-notes.api';
import {
  RELEASE_NOTE_ITEM_KINDS,
  ReleaseNoteItem,
  ReleaseNoteItemKind,
  ReleaseNotePayload,
  ReleaseNoteRow,
} from './data-access/release-notes.models';

interface ReleaseNoteModalData {
  value: string;
}

interface ReleaseNoteFormValue {
  id: ObjectId | null;
  title: LocalizedText;
  summary: LocalizedText;
  items: ReleaseNoteItem[];
}

/**
 * The loaded row, carried out of `load`: `toForm` is applied with
 * `patchValue`, which cannot grow the items FormArray, so the items are
 * seeded from the row once the store reports `loaded` (CLAUDE.md, "FormStore
 * exposes the form, not the record").
 */
@Injectable()
class LoadedReleaseNote {
  readonly row = signal<ReleaseNoteRow | null>(null);
}

/**
 * Write or correct a release note: a title, an optional line under it, and
 * the items — each one new, improved or fixed, in both languages.
 *
 * Saving never publishes: a new note is a draft, and going out to every
 * laboratory is its own button on the list. A PUBLISHED note can still be
 * edited — the laboratories read it live, so a typo is fixed for everyone —
 * and the modal says so, because it reaches them at once.
 */
@Component({
  selector: 'app-release-note-form-modal',
  templateUrl: './release-note-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl, Select, Option, Btn, Alert],
  providers: [
    LoadedReleaseNote,
    provideFormStore<ReleaseNoteRow | null, ReleaseNoteRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          title: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          summary: fb.group({ ar: fb.control(''), en: fb.control('') }),
          items: fb.array<FormGroup>([]),
        });
      },
      load: () => {
        const { value } = inject<ReleaseNoteModalData>(DIALOG_DATA);
        const holder = inject(LoadedReleaseNote);
        return value === 'new'
          ? of(null)
          : inject(ReleaseNotesApi)
              .get(value)
              .pipe(tap((row) => holder.row.set(row)));
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              title: row.title,
              summary: { ar: row.summary?.ar ?? '', en: row.summary?.en ?? '' },
            }
          : { id: null, title: { ar: '', en: '' }, summary: { ar: '', en: '' } },
      submit: (value) => {
        const v = value as unknown as ReleaseNoteFormValue;
        const api = inject(ReleaseNotesApi);
        // An empty summary is left out rather than stored as two blanks.
        const summary = v.summary?.ar?.trim() || v.summary?.en?.trim() ? { summary: v.summary } : {};
        const body: ReleaseNotePayload = {
          title: v.title,
          ...summary,
          items: (v.items ?? []).map((item) => ({ kind: item.kind, text: item.text })),
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'portal.releaseNotes.saved',
      embedded: true,
    }),
  ],
})
export class ReleaseNoteFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<ReleaseNoteRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ReleaseNoteModalData>(DIALOG_DATA).value === 'new';
  protected readonly kinds = RELEASE_NOTE_ITEM_KINDS;

  private readonly holder = inject(LoadedReleaseNote);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /** Editing what the laboratories are already reading. */
  protected readonly published = signal(false);
  private seeded = false;

  protected get items(): FormArray<FormGroup> {
    return this.form.get('items') as FormArray<FormGroup>;
  }

  constructor() {
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.dialogRef.close(true));

    // A new note starts with one line to fill in.
    if (this.isNew) this.items.push(this.itemGroup());

    effect(() => {
      if (this.seeded || this.store.status() !== 'loaded') return;
      const row = this.holder.row();
      if (!row) return;
      this.seeded = true;
      this.published.set(row.state === 'published');
      this.items.clear();
      for (const item of row.items ?? []) this.items.push(this.itemGroup(item));
      this.items.markAsPristine();
    });
  }

  private itemGroup(item?: Partial<ReleaseNoteItem>): FormGroup {
    return this.fb.group({
      kind: this.fb.control<ReleaseNoteItemKind>(item?.kind ?? 'new'),
      text: this.fb.group({
        ar: this.fb.control(item?.text?.ar ?? '', Validators.required),
        en: this.fb.control(item?.text?.en ?? '', Validators.required),
      }),
    });
  }

  protected addItem(): void {
    this.items.push(this.itemGroup());
    this.items.markAsDirty();
  }

  protected removeItem(index: number): void {
    this.items.removeAt(index);
    this.items.markAsDirty();
  }
}
