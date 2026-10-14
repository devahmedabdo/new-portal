import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injectable,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Observable, of, switchMap } from 'rxjs';
import {
  DisplayWith,
  Form,
  FormFieldRegisterDirective,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select } from '@space/ui';

import { LocalizedText, ObjectId } from '../../core/models/erp.models';
import { PhotoIntent, ProfilePhotoField } from '../../shared/profile-photo/profile-photo-field';
import { UsersApi } from './data-access/users.api';
import { erpRoleId, ErpUserPayload, ErpUserRow } from './data-access/users.models';

interface UserModalData {
  value: string;
}

interface UserFormValue {
  id: ObjectId | null;
  name: LocalizedText;
  username: string;
  password: string;
  phone: string;
  roleId: ObjectId;
  /** Locked server-side; the modal renders a system record read-only. */
  isSystem: boolean;
  photo: PhotoIntent;
  /** Whether the record already has a photo, so "remove" has something to do. */
  hasPhoto: boolean;
}

/**
 * The picked photo, shared between the template and `submit`.
 *
 * A `File` cannot live in the form group — see `ProfilePhotoField` for why the
 * change-stack cannot see one — so the form carries the INTENT and this carries
 * the bytes. It is provided on the component because `submit` runs in the
 * component's injection context but holds no reference to the instance.
 */
@Injectable()
class PickedPhoto {
  readonly control = new FormControl<File | null>(null);
}

/**
 * Applies whatever the form decided about the photo, after the record itself
 * has been saved.
 *
 * It runs SECOND, and on create it can only run second: bytes are posted to
 * `/users/:id/profile-image` and there is no id until the user exists. A photo
 * that fails to upload therefore leaves a user who was created without one,
 * which the next edit fixes — the alternative, refusing to create the login at
 * all because its picture would not go up, is plainly worse.
 */
function applyPhoto(
  api: UsersApi,
  file: File | null,
  row: ErpUserRow,
  intent: PhotoIntent,
): Observable<ErpUserRow> {
  if (intent === 'replace' && file) return api.uploadProfileImage(row._id, file);
  // Guarded on the row rather than the intent alone: deleting a photo that is
  // not there is a 4xx, and it would surface as a failed save of a form that
  // saved perfectly well.
  if (intent === 'remove' && row.profileImage) return api.deleteProfileImage(row._id);
  return of(row);
}

/**
 * Create or edit a factory user.
 *
 * The password field is CREATE-ONLY. On edit it is absent rather than optional,
 * because `PATCH /users/:id` strips a password silently and still returns 200 —
 * a field there would look like it worked while changing nothing. Rotating one
 * goes through `PATCH /users/:id/password`, which the list exposes as its own
 * action.
 *
 * The **photo** has the same shape for a related reason: bytes do not travel in
 * a JSON body, so it has its own endpoints and `PATCH /users/:id` ignores it.
 * The difference is that this form drives those endpoints itself, as a second
 * step after the record is saved, so one Save covers the whole form rather than
 * making a picture a separate ceremony.
 *
 * A **system record is read-only here, including its photo**, and that is not a
 * client-side nicety — the server refuses every write to one. Its holder edits
 * their own name, phone and photo from the user menu instead, through `/auth`;
 * see the alert this modal renders.
 *
 * `username` is lowercased before sending because the server stores it that
 * way; submitting the typed casing would just come back changed.
 *
 * `phone` is sent as `''` rather than `null` when cleared. The API folds `null`
 * into "not provided", so a null would leave the stored phone untouched — the
 * opposite of what clearing a field means.
 *
 * The role dropdown is fed by `GET /roles/lookup`, so it can only ever offer
 * ERP roles; a lab or platform role is not addressable from here at all.
 */
@Component({
  selector: 'app-user-form-modal',
  templateUrl: './user-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    FormFieldRegisterDirective,
    SaControl,
    Select,
    Option,
    Alert,
    ProfilePhotoField,
  ],
  providers: [
    PickedPhoto,
    provideFormStore<ErpUserRow | null, ErpUserRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const isNew = inject<UserModalData>(DIALOG_DATA).value === 'new';
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          username: fb.control('', [Validators.required, Validators.minLength(3)]),
          // Create-only: on edit the field is not rendered and stays empty.
          password: fb.control(
            '',
            isNew ? [Validators.required, Validators.minLength(8)] : [],
          ),
          phone: fb.control(''),
          roleId: fb.control<ObjectId | null>(null, Validators.required),
          isSystem: fb.control(false),
          // The photo's INTENT, not its bytes. See `PickedPhoto`.
          photo: fb.control<PhotoIntent>(''),
          // Whether the loaded row had one. Never written to, so it never shows
          // up on the change-stack; it is here so the panel and `submit` read
          // the same fact rather than each keeping their own copy.
          hasPhoto: fb.control(false),
        });
      },
      load: () => {
        const { value } = inject<UserModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(UsersApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              username: row.username,
              password: '',
              phone: row.phone ?? '',
              roleId: erpRoleId(row),
              isSystem: !!row.isSystem,
              photo: '',
              hasPhoto: !!row.profileImage,
            }
          : {
              id: null,
              name: { ar: '', en: '' },
              username: '',
              password: '',
              phone: '',
              roleId: null,
              isSystem: false,
              photo: '',
              hasPhoto: false,
            },
      submit: (value) => {
        const v = value as unknown as UserFormValue;
        const api = inject(UsersApi);
        const file = inject(PickedPhoto).control.value;
        const username = v.username.trim().toLowerCase();
        // `''` clears it; `null` would read as "leave unchanged".
        const phone = v.phone?.trim() ?? '';

        const saved = v.id
          ? api.update(v.id, { name: v.name, username, phone, roleId: v.roleId })
          : api.create({
              name: v.name,
              username,
              password: v.password,
              phone,
              roleId: v.roleId,
            } as ErpUserPayload);

        return saved.pipe(switchMap((row) => applyPhoto(api, file, row, v.photo)));
      },
      successToastKey: 'factory.users.saved',
      embedded: true,
    }),
  ],
})
export class UserFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<ErpUserRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<UserModalData>(DIALOG_DATA).value === 'new';

  protected readonly picked = inject(PickedPhoto);

  /** System users are locked server-side; the modal renders them read-only. */
  private readonly locked = signal(false);
  protected readonly editable = computed(() => !this.locked());

  /** Whether the loaded row has a photo, so the panel offers to remove it. */
  protected readonly hasPhoto = signal(false);

  /**
   * Ticks on every edit, so the fallback initial below tracks the name as it is
   * typed. The store keeps its own value signal private, and this component is
   * OnPush — without a signal to depend on, the letter would be whatever the
   * form held the last time something else ran change detection.
   */
  private readonly edits = toSignal(this.form.valueChanges, { initialValue: null });

  /** The first letter, which is what an avatar falls back to everywhere here. */
  protected readonly initial = computed(() => {
    this.edits();
    const value = this.form.getRawValue() as unknown as UserFormValue;
    const text = value?.name?.en || value?.name?.ar || value?.username || '';
    return text.charAt(0).toUpperCase() || '?';
  });

  private readonly api = inject(UsersApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /** Never surface the typed password in the change-stack popover. */
  protected readonly passwordDisplay: DisplayWith = (value) => (value ? '******' : '-');

  /** How the photo panel fetches the picture already on this user. */
  protected readonly loadPhoto = () => {
    const { id } = this.form.getRawValue() as unknown as UserFormValue;
    return this.api.downloadProfileImage(id!);
  };

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      // A truthy result tells the list behind this modal a save landed.
      .subscribe(() => this.dialogRef.close(true));

    effect(() => {
      if (this.store.status() !== 'loaded') return;
      const value = this.form.getRawValue() as unknown as UserFormValue;

      if (value.isSystem && !this.locked()) {
        this.locked.set(true);
        this.form.disable();
        // Disabled separately: it is not a member of the group, so
        // `form.disable()` does not reach it.
        this.picked.control.disable({ emitEvent: false });
      }

      if (value.hasPhoto) this.hasPhoto.set(true);
    });
  }
}
