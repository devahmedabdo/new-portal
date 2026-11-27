import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  WritableSignal,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormArray,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { Alert, Btn, Card, SaControl, Selection, Uploader } from '@space/ui';
import { map, startWith, tap } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { PERM } from '../../core/permissions/perm-keys';
import { MAX_INLINE_IMAGE_MB, inlineImagesAsPicked, storedImage } from '@lab-shared/reports';
import { LabProfileApi } from './data-access/lab-profile.api';
import {
  CustomFieldKind,
  LabCustomField,
  LabProfile,
  LabProfilePayload,
  LabSignature,
  MAX_CUSTOM_FIELDS,
  MAX_SIGNATURES,
  SignatureMode,
  newCustomFieldKey,
} from './data-access/lab-profile.models';

/** The record behind the form — FormStore exposes the form, not the row. */
interface ProfileHolder {
  row: WritableSignal<LabProfile | null>;
}
const PROFILE_HOLDER = new InjectionToken<ProfileHolder>('PROFILE_HOLDER');

/** Plain text fields: trimmed, and `''` to remove — which is what the API reads it as. */
const TEXT_FIELDS = [
  'phone',
  'whatsapp',
  'email',
  'website',
  'address',
  'licenseNumber',
  'taxNumber',
  'accreditation',
  'reportFooterNote',
] as const;

/** An image signature without an image is a 422 on save; say so on the row first. */
function imageWhenImageMode(group: AbstractControl): ValidationErrors | null {
  return group.get('mode')?.value === 'image' && !group.get('image')?.value
    ? { imageRequired: true }
    : null;
}

/** So is a picture field of the lab's own without its picture. */
function imageWhenImageKind(group: AbstractControl): ValidationErrors | null {
  return group.get('kind')?.value === 'image' && !group.get('image')?.value
    ? { imageRequired: true }
    : null;
}

/**
 * The lab profile (`/lab-profile`) — what the lab's result reports print about
 * the lab itself: the English name, logo and stamp, contacts, registration
 * numbers, a footer line, the people who sign, and any field the lab adds of its
 * own for its letterhead to place.
 *
 * Images are picked with `sa-uploader` and kept inside the profile as data URLs
 * (`inline-images.ts`): the tenant API has no file store, and caps each image.
 *
 * Two things this page does beyond the form:
 *  - the signatures and the lab's own fields are FormArrays, which `patchValue`
 *    cannot grow, so they are seeded from the loaded row once and that becomes
 *    the clean baseline — the page must not open saying it has unsaved changes;
 *  - a save patches the session's tenant, because the header and every exported
 *    document read the lab's name and logo from it.
 */
@Component({
  selector: 'app-lab-profile-page',
  templateUrl: './lab-profile-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    HasPermDirective,
    Card,
    Alert,
    Btn,
    SaControl,
    Selection,
    Form,
    FormSaveBar,
    Uploader,
  ],
  providers: [
    { provide: PROFILE_HOLDER, useFactory: (): ProfileHolder => ({ row: signal(null) }) },
    provideFormStore<LabProfile, LabProfile>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          code: fb.control({ value: '', disabled: true }),
          logo: fb.control(''),
          stamp: fb.control(''),
          phone: fb.control(''),
          whatsapp: fb.control(''),
          email: fb.control('', Validators.email),
          website: fb.control(''),
          address: fb.control(''),
          licenseNumber: fb.control(''),
          taxNumber: fb.control(''),
          accreditation: fb.control(''),
          reportFooterNote: fb.control(''),
          signatures: fb.array<FormGroup>([]),
          customFields: fb.array<FormGroup>([]),
        });
      },
      load: () => {
        const holder = inject(PROFILE_HOLDER);
        return inject(LabProfileApi)
          .get()
          .pipe(tap((row) => holder.row.set(row)));
      },
      toForm: (row) => ({
        name: row.name ?? { ar: '', en: '' },
        code: row.code ?? '',
        logo: row.logo ?? '',
        stamp: row.stamp ?? '',
        ...Object.fromEntries(TEXT_FIELDS.map((key) => [key, row[key] ?? ''])),
      }),
      submit: (value) => {
        const v = value as Record<string, any>;
        const payload: LabProfilePayload = {
          name: { ar: String(v['name'].ar).trim(), en: String(v['name'].en).trim() },
          logo: v['logo'] ?? '',
          stamp: v['stamp'] ?? '',
          ...Object.fromEntries(TEXT_FIELDS.map((key) => [key, String(v[key] ?? '').trim()])),
          signatures: (v['signatures'] ?? []).map((signature: Record<string, any>) => {
            const title = String(signature['title'] ?? '').trim();
            const text = String(signature['text'] ?? '').trim();
            return {
              ...(signature['_id'] ? { _id: signature['_id'] } : {}),
              name: String(signature['name']).trim(),
              ...(title ? { title } : {}),
              mode: signature['mode'],
              // Only the half the mode uses — a replaced image does not linger
              // behind a text signature.
              ...(signature['mode'] === 'image' ? { image: signature['image'] } : text ? { text } : {}),
              showOnReport: Boolean(signature['showOnReport']),
            } satisfies LabSignature;
          }),
          customFields: (v['customFields'] ?? []).map((field: Record<string, any>) => {
            const text = String(field['text'] ?? '').trim();
            return {
              // Sent back as it came: the letterhead names the field by it.
              key: field['key'],
              label: String(field['label']).trim(),
              kind: field['kind'],
              // Only the half the kind uses, as with a signature.
              ...(field['kind'] === 'image' ? { image: field['image'] } : text ? { text } : {}),
            } satisfies LabCustomField;
          }),
        };
        return inject(LabProfileApi).update(payload);
      },
      successToastKey: 'lis.labProfile.saved',
      embedded: true,
    }),
  ],
})
export class LabProfilePage {
  protected readonly PERM = PERM;
  protected readonly MAX_SIGNATURES = MAX_SIGNATURES;
  protected readonly MAX_CUSTOM_FIELDS = MAX_CUSTOM_FIELDS;
  protected readonly MAX_IMAGE_MB = MAX_INLINE_IMAGE_MB;
  protected readonly storedImage = storedImage;

  protected readonly store = inject(FormStoreProvider) as FormStore<LabProfile, LabProfile>;
  protected readonly form = this.store.form;

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly holder = inject(PROFILE_HOLDER);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private seeded = false;

  /**
   * The form as the uploaders read it. A signal because a picked image is
   * written back asynchronously, outside any template event — without one the
   * `[existing]` bindings would not repaint until something else changed.
   */
  protected readonly value = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue() as Record<string, any>),
    ),
    { initialValue: this.form.getRawValue() as Record<string, any> },
  );

  protected get signatures(): FormArray<FormGroup> {
    return this.form.get('signatures') as FormArray<FormGroup>;
  }

  protected get customFields(): FormArray<FormGroup> {
    return this.form.get('customFields') as FormArray<FormGroup>;
  }

  constructor() {
    inlineImagesAsPicked(this.form, this.destroyRef);

    effect(() => {
      if (this.seeded || this.store.status() !== 'loaded') return;
      const row = this.holder.row();
      if (!row) return;
      this.seeded = true;
      this.signatures.clear();
      for (const signature of row.signatures ?? []) {
        this.signatures.push(this.signatureGroup(signature));
      }
      this.customFields.clear();
      for (const field of row.customFields ?? []) {
        this.customFields.push(this.customFieldGroup(field));
      }
      // What was just seeded IS the saved state.
      this.store.markSaved();
    });

    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      const row = saved as LabProfile | null;
      if (row) this.auth.patchTenant({ name: row.name, logo: row.logo || null });
    });
  }

  protected addSignature(): void {
    if (this.signatures.length >= MAX_SIGNATURES) return;
    this.signatures.push(this.signatureGroup());
    this.signatures.markAsDirty();
  }

  protected removeSignature(index: number): void {
    this.signatures.removeAt(index);
    this.signatures.markAsDirty();
  }

  protected addCustomField(): void {
    if (this.customFields.length >= MAX_CUSTOM_FIELDS) return;
    this.customFields.push(this.customFieldGroup());
    this.customFields.markAsDirty();
  }

  /** A letterhead that still places it prints nothing there, and the designer says so. */
  protected removeCustomField(index: number): void {
    this.customFields.removeAt(index);
    this.customFields.markAsDirty();
  }

  /** `''` is how the API is told to remove a stored image. */
  protected clearImage(control: AbstractControl | null): void {
    control?.setValue('');
    control?.markAsDirty();
  }

  protected modeOf(index: number): SignatureMode {
    return this.signatures.at(index)?.get('mode')?.value as SignatureMode;
  }

  protected missingImage(index: number): boolean {
    const group = this.signatures.at(index);
    return Boolean(group?.hasError('imageRequired') && group.touched);
  }

  protected kindOf(index: number): CustomFieldKind {
    return this.customFields.at(index)?.get('kind')?.value as CustomFieldKind;
  }

  protected missingFieldImage(index: number): boolean {
    const group = this.customFields.at(index);
    return Boolean(group?.hasError('imageRequired') && group.touched);
  }

  private signatureGroup(signature?: Partial<LabSignature>): FormGroup {
    return this.fb.group(
      {
        _id: this.fb.control(signature?._id ?? ''),
        name: this.fb.control(signature?.name ?? '', Validators.required),
        title: this.fb.control(signature?.title ?? ''),
        mode: this.fb.control<SignatureMode>(signature?.mode ?? 'text'),
        image: this.fb.control(signature?.image ?? ''),
        text: this.fb.control(signature?.text ?? ''),
        showOnReport: this.fb.control(signature?.showOnReport ?? true),
      },
      { validators: imageWhenImageMode },
    );
  }

  private customFieldGroup(field?: Partial<LabCustomField>): FormGroup {
    return this.fb.group(
      {
        // Made up once, when the field is added, and never shown or changed.
        key: this.fb.control(field?.key ?? newCustomFieldKey()),
        label: this.fb.control(field?.label ?? '', [Validators.required, Validators.maxLength(80)]),
        kind: this.fb.control<CustomFieldKind>(field?.kind ?? 'text'),
        text: this.fb.control(field?.text ?? '', Validators.maxLength(300)),
        image: this.fb.control(field?.image ?? ''),
      },
      { validators: imageWhenImageKind },
    );
  }
}
