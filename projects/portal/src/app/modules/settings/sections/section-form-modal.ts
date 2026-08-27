import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ConfirmService, ModalShell } from '@space-ui/modal';
import { Badge, Btn, SaControl, StatusChanger, ToastService } from '@space-ui/ui';
import { of } from 'rxjs';

import { Id } from '../../../core/models/hd.models';
import { SectionsApi } from '../data-access/settings.api';
import {
  EMPTY_LOCALIZED,
  RecordStatus,
  SectionChild,
  SectionPayload,
  SectionRow,
} from '../data-access/settings.models';

interface SectionModalData {
  value: 'new' | SectionRow;
}

/** One sub-section row in the create-time form array. */
function childGroup(fb: NonNullableFormBuilder, child?: SectionChild) {
  return fb.group({
    name: fb.group({
      ar: fb.control(child?.name?.ar ?? '', Validators.required),
      en: fb.control(child?.name?.en ?? '', Validators.required),
    }),
    status: fb.control<RecordStatus>(child?.status ?? 1),
  });
}

/**
 * Create / edit a section and its sub-sections.
 *
 * A sub-section is a section that has a parent: same endpoints, its own id. So
 * on an existing section each one is added, renamed and deleted by its own
 * request the moment you do it — rather than being spliced into an array and
 * posted with the parent, which is what this used to do and which threw the
 * change away entirely if the parent form was never saved.
 *
 * The exception is a section being created: there is no id yet for a child to
 * point at, so those travel inline with the parent, which the API accepts on
 * create only.
 */
@Component({
  selector: 'app-section-form-modal',
  templateUrl: './section-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    StatusChanger,
    Badge,
    Btn,
  ],
  providers: [
    provideFormStore<SectionRow | null, SectionRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);

        return fb.group({
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          status: fb.control<RecordStatus>(1),
          childs: fb.array<ReturnType<typeof childGroup>>([]),
        });
      },
      load: () => {
        const { value } = inject<SectionModalData>(DIALOG_DATA);
        return of(value === 'new' ? null : value);
      },
      toForm: (row) => ({
        name: row?.name ?? { ...EMPTY_LOCALIZED },
        status: row ? (row.status ?? 1) : 1,
      }),
      submit: (value) => {
        const v = value as {
          name: { ar: string; en: string };
          status: RecordStatus;
          childs: { name: { ar: string; en: string }; status: RecordStatus }[];
        };
        const { value: target } = inject<SectionModalData>(DIALOG_DATA);
        const api = inject(SectionsApi);

        if (target === 'new') {
          const body: SectionPayload = {
            name: v.name,
            status: v.status,
            childs: v.childs.map((child) => ({ name: child.name, status: child.status })),
          };
          return api.create(body);
        }

        // Children are not resent: each already reached the server on its own.
        return api.update(target.id, { name: v.name, status: v.status });
      },
      successToastKey: 'hd.settings.sections.saved',
      embedded: true,
    }),
  ],
})
export class SectionFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<SectionRow | null, unknown>;
  protected readonly form = this.store.form;

  private readonly data = inject<SectionModalData>(DIALOG_DATA);
  protected readonly isNew = this.data.value === 'new';

  /** The saved children of an existing section. */
  protected readonly children = signal<SectionChild[]>(
    this.data.value === 'new' ? [] : [...(this.data.value.childs ?? [])],
  );

  /** Which row is open for renaming, and which one has a request in flight. */
  protected readonly editingId = signal<Id | null>(null);
  protected readonly busy = signal(false);
  protected readonly adding = signal(false);

  /** Set once any child was written, so the list behind the modal refreshes. */
  private childrenChanged = false;

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(SectionsApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /** The add / rename fields — one at a time, so one form serves both. */
  protected readonly childForm = this.fb.group({
    name: this.fb.group({
      ar: this.fb.control('', Validators.required),
      en: this.fb.control('', Validators.required),
    }),
    status: this.fb.control<RecordStatus>(1),
  });

  protected get childs(): FormArray {
    return this.form.get('childs') as FormArray;
  }

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }

  // ----- create-time children, held until the parent exists ------------------

  protected addDraftChild(): void {
    this.childs.push(childGroup(this.fb));
    this.form.markAsDirty();
  }

  protected removeDraftChild(index: number): void {
    this.childs.removeAt(index);
    this.form.markAsDirty();
  }

  // ----- saved children, each its own record ---------------------------------

  protected startAdd(): void {
    this.editingId.set(null);
    this.childForm.reset({ name: { ar: '', en: '' }, status: 1 });
    this.adding.set(true);
  }

  protected startEdit(child: SectionChild): void {
    this.adding.set(false);
    this.childForm.reset({
      name: { ar: child.name?.ar ?? '', en: child.name?.en ?? '' },
      status: child.status ?? 1,
    });
    this.editingId.set(child.id ?? null);
  }

  protected cancelChildEdit(): void {
    this.adding.set(false);
    this.editingId.set(null);
  }

  protected saveChild(): void {
    if (this.busy()) return;
    if (this.childForm.invalid) {
      this.childForm.markAllAsTouched();
      return;
    }

    const parent = this.data.value;
    if (parent === 'new') return;

    const value = this.childForm.getRawValue();
    const editingId = this.editingId();
    this.busy.set(true);

    // Create takes the name only, matching the endpoint; status is a property
    // of a child that already exists.
    const request = editingId
      ? this.api.updateChild(editingId, { name: value.name, status: value.status })
      : this.api.createChild(parent.id, { name: value.name });

    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (saved) => {
        this.busy.set(false);
        this.childrenChanged = true;

        this.children.update((list) =>
          editingId
            ? list.map((child) =>
                child.id === editingId ? { ...child, ...value, ...(saved ?? {}) } : child,
              )
            : // The response carries the new record's id; what was sent stands
              // in for anything it leaves out.
              [...list, { ...value, ...(saved ?? {}) }],
        );

        this.cancelChildEdit();
        this.announce(
          editingId ? 'hd.settings.sections.childSaved' : 'hd.settings.sections.childAdded',
        );
      },
      error: () => this.busy.set(false),
    });
  }

  protected removeChild(child: SectionChild): void {
    const id = child.id;
    if (id === undefined || id === null) return;

    void this.confirm
      .ask({
        titleKey: 'hd.settings.sections.deleteChildTitle',
        messageKey: 'hd.settings.sections.deleteChildMessage',
        color: 'error',
        action: () => this.api.removeChild(id),
      })
      .then((ok) => {
        if (!ok) return;
        this.childrenChanged = true;
        this.children.update((list) => list.filter((item) => item.id !== id));
        if (this.editingId() === id) this.cancelChildEdit();
        this.announce('hd.settings.sections.childDeleted', 'delete', 'error');
      });
  }

  /**
   * Closing reports whether anything changed.
   *
   * A child write has already reached the server by this point, so the list
   * behind the modal is stale even when the parent form was never saved.
   */
  protected close(): void {
    this.dialogRef.close(this.childrenChanged);
  }

  private announce(key: string, icon = 'circle-check', type: 'success' | 'error' = 'success'): void {
    this.toaster.show({ message: this.transloco.translate(key), icon, type });
  }
}
