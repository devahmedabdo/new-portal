import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import {
  Form,
  FormFieldRegisterDirective,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { Alert, Card, SaControl, Uploader } from '@space/ui';
import { tap } from 'rxjs';

import { PERM } from '../../../core/permissions/perm-keys';
import { CompanyProfileApi } from '../data-access/company.api';
import { CompanyProfileStore } from '../data-access/company-profile.store';
import { CompanyProfile, CompanyProfilePayload } from '../data-access/company.models';

/**
 * Carries the loaded row out of the `load` factory.
 *
 * `FormStore` exposes the FORM, not the record behind it — there is no `data`
 * signal — and this screen needs one fact the form cannot hold: whether the
 * saved profile has a logo, which decides if the bytes are worth fetching.
 */
interface ProfileHolder {
  row: CompanyProfile | null;
}

const PROFILE_HOLDER = new InjectionToken<ProfileHolder>(
  'company-profile-row-holder',
);

/**
 * Who the factory is (`/settings/company`).
 *
 * ## This screen is the letterhead
 *
 * Nothing else reads it. Every field here appears at the top of every document
 * the factory prints, which is why the form says so rather than presenting a
 * list of boxes — somebody filling this in should know they are typing what a
 * customer will read.
 *
 * ## `taxNumber` is the field that matters
 *
 * An invoice without the seller's tax registration number is not a tax invoice
 * in Egypt. It is one text box among eight and it is the reason this entity was
 * built, so the form calls it out instead of leaving it in alphabetical
 * company.
 *
 * ## Almost nothing is required, and that is the server's decision
 *
 * `updateCompanyProfileSchema` makes every field optional — including the name
 * — because "a factory part-way through filling this in must still be able to
 * save. A screen that refused until every box was filled is a screen that gets
 * one field entered and then abandoned."
 *
 * So this form adds no `required` validators. It would not merely be
 * cosmetic: the save bar disables Save while the form is invalid, so a
 * `required` here would block a partial save the API accepts — refusing writes
 * that would have succeeded, which is the trap the goods-receipt tolerance note
 * describes. The one validator present is `email`, which rejects a malformed
 * address rather than a missing one, and Angular's `Validators.email` passes an
 * empty string.
 *
 * Server-side 422s still land under their own field: `FormStore.save()` routes
 * them through `applyServerErrors` onto each control's `server` error key,
 * which `sa-control` renders beneath the input.
 *
 * ## The logo is uploaded separately, and immediately
 *
 * Bytes do not travel in a JSON body, so it has its own endpoint — and it saves
 * on pick rather than on submit. A form where seven fields save with a button
 * and the eighth saves with the same button but through a different request is
 * a form that half-saves when one of the two fails. It is therefore NOT part of
 * the form store, and never appears in the change-stack.
 *
 * ## Saving invalidates the print store
 *
 * Otherwise the letterhead goes on printing the old name until the tab is
 * reloaded — staleness nobody would connect to the edit they just made.
 */
@Component({
  selector: 'app-company-profile-page',
  templateUrl: './company-profile-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    Form,
    FormSaveBar,
    FormFieldRegisterDirective,
    SaControl,
    Uploader,
    Card,
    Alert,
  ],
  providers: [
    { provide: PROFILE_HOLDER, useFactory: (): ProfileHolder => ({ row: null }) },
    ...provideFormStore<CompanyProfile, CompanyProfile>({
      /**
       * The form's shape IS the payload's shape, nested groups and all.
       *
       * It was flat once — `nameAr`, `nameEn` — on the grounds that the form
       * has no array and no reuse, and that a nested group invites
       * `formControlName="name.ar"`, which throws while rendering.
       *
       * That reasoning missed the thing that decides it. A 422 from this API
       * is keyed by the PAYLOAD path: `{"name.ar": "Must be text"}`, verified
       * against the live endpoint. `applyServerErrors` resolves that key
       * against the form, so a flat form has no `name.ar` to put it on and the
       * message falls through to the form-level banner — a red bar at the top
       * saying something is wrong with a field it cannot point at. `phone`
       * worked and `name.ar` did not, which is the confusing half of the bug.
       *
       * Matching the shapes means the form path, the payload path and the
       * server's error path are one string, so there is nothing to keep in
       * step. The render-time trap is real and the answer to it is
       * `<div formGroupName="name">` in the template, not a flatter form.
       */
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          name: fb.group({ ar: '', en: '' }),
          address: fb.group({ ar: '', en: '' }),
          documentFooter: fb.group({ ar: '', en: '' }),
          phone: '',
          // Format, not presence — see the class note on why nothing is
          // `required`. An empty string passes.
          email: ['', Validators.email],
          website: '',
          taxNumber: '',
          commercialRegister: '',
        });
      },

      load: () => {
        const holder = inject(PROFILE_HOLDER);
        return inject(CompanyProfileApi)
          .current()
          .pipe(tap((row) => (holder.row = row)));
      },

      /** Same shape both ways; this only supplies '' for what the row omits. */
      toForm: (row) => ({
        name: { ar: row.name?.ar ?? '', en: row.name?.en ?? '' },
        address: { ar: row.address?.ar ?? '', en: row.address?.en ?? '' },
        documentFooter: {
          ar: row.documentFooter?.ar ?? '',
          en: row.documentFooter?.en ?? '',
        },
        phone: row.phone ?? '',
        email: row.email ?? '',
        website: row.website ?? '',
        taxNumber: row.taxNumber ?? '',
        commercialRegister: row.commercialRegister ?? '',
      }),

      /** Only trims — the shape already matches. */
      toPayload: (value) => {
        const trim = (input: unknown): unknown =>
          typeof input === 'string'
            ? input.trim()
            : input && typeof input === 'object'
              ? Object.fromEntries(
                  Object.entries(input as Record<string, unknown>).map(
                    ([key, inner]) => [key, trim(inner)],
                  ),
                )
              : input;
        return trim(value) as CompanyProfilePayload;
      },

      submit: (payload) => {
        const holder = inject(PROFILE_HOLDER);
        const printStore = inject(CompanyProfileStore);
        return inject(CompanyProfileApi)
          .update(payload as CompanyProfilePayload)
          .pipe(
            tap((row) => {
              holder.row = row;
              // Every printed document reads the store, not this screen.
              printStore.invalidate();
            }),
          );
      },

      successToastKey: 'factory.companyProfile.saved',
    }),
  ],
})
export class CompanyProfilePage {
  protected readonly PERM = PERM;

  protected readonly store = inject(FormStoreProvider) as FormStore<
    CompanyProfile,
    CompanyProfile
  >;

  /** An object URL for the current logo, or `null`. */
  protected readonly logoUrl = signal<string | null>(null);
  /** True while the logo is uploading or being removed — its own request. */
  protected readonly logoBusy = signal(false);

  /**
   * MIRRORS the server, never a stricter guess.
   *
   * A tighter client rule refuses uploads that would have succeeded; a looser
   * one stays quiet about ones that fail, and the second is what makes people
   * stop trusting the screen. Both come from `ErpCompanyProfile`.
   */
  protected readonly LOGO_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';
  protected readonly LOGO_MAX_MB = 4;

  private readonly api = inject(CompanyProfileApi);
  private readonly printStore = inject(CompanyProfileStore);
  private readonly permissions = inject(PermissionsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly holder = inject(PROFILE_HOLDER);

  protected readonly canEdit = computed(() =>
    this.permissions.has(PERM.companyProfileUpdate),
  );

  /** The uploader's value. Held here because the upload is ours to make. */
  protected readonly logoControl = new FormControl<File | null>(null);

  /** Once per page, not once per save — a save cannot change the logo. */
  private logoSynced = false;

  constructor() {
    // `status()` reaches 'loaded' again after every save, hence the latch.
    effect(() => {
      if (this.store.status() !== 'loaded' || this.logoSynced) return;
      this.logoSynced = true;
      if (this.holder.row?.logo?.fileKey) this.loadLogo();
    });

    this.logoControl.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((file) => {
        if (file) this.uploadLogo(file);
      });
  }

  protected removeLogo(): void {
    if (this.logoBusy()) return;
    this.logoBusy.set(true);
    this.api
      .deleteLogo()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (profile) => {
          this.holder.row = profile;
          this.setLogoUrl(null);
          this.printStore.invalidate();
          this.logoBusy.set(false);
        },
        error: () => this.logoBusy.set(false),
      });
  }

  private uploadLogo(file: File): void {
    this.logoBusy.set(true);
    this.api
      .uploadLogo(file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (profile) => {
          this.holder.row = profile;
          this.logoControl.reset(null, { emitEvent: false });
          this.loadLogo();
          this.printStore.invalidate();
          this.logoBusy.set(false);
        },
        error: () => {
          // Clear the picker so the same file can be retried — leaving it set
          // makes a second attempt look like nothing happened.
          this.logoControl.reset(null, { emitEvent: false });
          this.logoBusy.set(false);
        },
      });
  }

  /**
   * Fetches the bytes and holds an object URL.
   *
   * Never an `img src` pointing at the endpoint: it is authenticated, so a bare
   * URL arrives with no bearer token, and it is served as an attachment so a
   * browser would download rather than render it.
   */
  private loadLogo(): void {
    this.api
      .downloadLogo()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => this.setLogoUrl(res.body),
        error: () => this.setLogoUrl(null),
      });
  }

  /** Swaps the object URL, revoking the previous one. */
  private setLogoUrl(blob: Blob | null): void {
    const previous = this.logoUrl();
    if (previous) URL.revokeObjectURL(previous);
    this.logoUrl.set(blob ? URL.createObjectURL(blob) : null);
  }
}
