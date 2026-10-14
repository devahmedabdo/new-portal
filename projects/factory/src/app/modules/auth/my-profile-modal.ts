import { DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injectable,
  computed,
  inject,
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
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { SaControl } from '@space/ui';

import { AuthService } from '../../core/auth/auth.service';
import { ErpProfile } from '../../core/auth/auth.models';
import { LocalizedText } from '../../core/models/erp.models';
import { PhotoIntent, ProfilePhotoField } from '../../shared/profile-photo/profile-photo-field';

interface ProfileFormValue {
  name: LocalizedText;
  phone: string;
  photo: PhotoIntent;
  hasPhoto: boolean;
}

/** The picked photo, shared with `submit`. See `ProfilePhotoField`. */
@Injectable()
class PickedPhoto {
  readonly control = new FormControl<File | null>(null);
}

/** Applies whatever the form decided about the photo, after the record is saved. */
function applyPhoto(
  auth: AuthService,
  file: File | null,
  profile: ErpProfile,
  intent: PhotoIntent,
): Observable<ErpProfile> {
  if (intent === 'replace' && file) return auth.uploadOwnProfileImage(file);
  // Guarded on the record: removing a photo that is not there is a 4xx, and it
  // would surface as a failed save of a form that saved perfectly well.
  if (intent === 'remove' && profile.profileImage) return auth.removeOwnProfileImage();
  return of(profile);
}

/**
 * Your own name, phone and photo (`PATCH /auth/profile`, `POST` and
 * `DELETE /auth/profile-image`).
 *
 * ## Why this exists beside the users screen
 *
 * The users screen administers OTHER people, and it cannot administer everyone:
 * the account a new installation is seeded with is an `isSystem` record, and
 * the server refuses every write to one — deliberately, because nobody should
 * be able to rename, repoint or retire the one login that can do everything.
 * That left the super-admin unable to be given a real name, a phone number or a
 * face by anybody, including itself.
 *
 * These routes are the way out, and they are safe for the same reason
 * `PATCH /auth/change-password` already was: the recipient comes from the
 * token, so no id is accepted, and the payload reaches `name` and `phone` and
 * nothing else. `roleId`, `username`, `status` and `isSystem` — everything the
 * system-record guard actually protects — stay unreachable.
 *
 * It is offered to EVERY login rather than only to the super-admin. Restricting
 * it would mean a rule reading "only the system account may correct its own
 * name", which is a stranger rule than the one it replaces — and a storekeeper
 * fixing the spelling of their own name needs no permission from anybody.
 *
 * `perms` are untouched: `AuthService.mergeIntoSession` folds the changed fields
 * into the stored session field by field, because assigning the profile
 * wholesale would drop the permission map that arrived with the login and hide
 * half the app until the next sign-in.
 */
@Component({
  selector: 'app-my-profile-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    ProfilePhotoField,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('auth.myProfile')" size="md" variant="center">
        <form appForm [formGroup]="form" class="grid gap-4">
          <app-profile-photo-field
            [fileControl]="picked.control"
            [intentControl]="form.get('photo')"
            [hasPhoto]="hasPhoto()"
            [initial]="initial()"
            [load]="loadPhoto"
          />

          <div formGroupName="name" class="grid gap-4 sm:grid-cols-2">
            <sa-control
              formControlName="ar"
              [required]="true"
              [label]="t('factory.users.fields.nameAr')"
            ></sa-control>
            <sa-control
              formControlName="en"
              [required]="true"
              [label]="t('factory.users.fields.nameEn')"
            ></sa-control>
          </div>

          <sa-control
            formControlName="phone"
            autocomplete="tel"
            [label]="t('factory.users.fields.phone')"
          ></sa-control>

          <!--
            Said in the open, because the modal offers a name and a picture and
            NOT the two fields somebody might expect beside them. Neither is an
            omission: the username is the credential half of signing in, and the
            role is the whole of what this login may do.
          -->
          <p class="text-xs text-ink-secondary">{{ t('auth.myProfileNote') }}</p>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    PickedPhoto,
    provideFormStore<ErpProfile, ErpProfile>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          phone: fb.control(''),
          // The photo's INTENT, not its bytes. See `ProfilePhotoField`.
          photo: fb.control<PhotoIntent>(''),
          hasPhoto: fb.control(false),
        });
      },
      // Read fresh rather than from the session: the session's copy is what the
      // login response carried, and this is the screen where being a version
      // behind would be visible.
      load: () => inject(AuthService).profile(),
      toForm: (profile) => ({
        name: profile.name,
        phone: profile.phone ?? '',
        photo: '',
        hasPhoto: !!profile.profileImage,
      }),
      submit: (value) => {
        const v = value as unknown as ProfileFormValue;
        const auth = inject(AuthService);
        const file = inject(PickedPhoto).control.value;

        return auth
          // `''` clears it; `null` would read as "leave unchanged".
          .updateOwnProfile({ name: v.name, phone: v.phone?.trim() ?? '' })
          .pipe(switchMap((profile) => applyPhoto(auth, file, profile, v.photo)));
      },
      successToastKey: 'auth.profileSaved',
      embedded: true,
    }),
  ],
})
export class MyProfileModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<ErpProfile, ErpProfile>;
  protected readonly form = this.store.form;
  protected readonly picked = inject(PickedPhoto);

  private readonly auth = inject(AuthService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /** Ticks on every edit, so the fallback initial tracks the name as it is typed. */
  private readonly edits = toSignal(this.form.valueChanges, { initialValue: null });

  protected readonly hasPhoto = computed(() => {
    this.edits();
    return !!(this.form.getRawValue() as unknown as ProfileFormValue).hasPhoto;
  });

  protected readonly initial = computed(() => {
    this.edits();
    const value = this.form.getRawValue() as unknown as ProfileFormValue;
    const text = value?.name?.en || value?.name?.ar || '';
    return text.charAt(0).toUpperCase() || '?';
  });

  /** How the photo panel fetches the picture already on this login. */
  protected readonly loadPhoto = () => this.auth.ownProfileImage();

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
