import { HttpResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Observable } from 'rxjs';
import { FormFieldRegisterDirective } from '@space/ui-form';
import { Btn, Uploader } from '@space/ui';

/**
 * What is to happen to a profile photo when its form is saved.
 *
 * `''` leaves it alone — what an edit that never touched the picture means;
 * `replace` uploads whatever the file control is holding; `remove` deletes the
 * one on the record.
 */
export type PhotoIntent = '' | 'replace' | 'remove';

/**
 * What the server accepts as a profile photo — a **narrower** list than an
 * expense scan's, and mirrored here rather than loosened.
 *
 * HEIC and PDF are missing on purpose: an expense attachment is downloaded and
 * opened by the operating system, while an avatar is painted in an `img` tag,
 * and no browser paints a HEIC. Offering one in the file dialog would let
 * somebody pick a photo straight off their phone and then get a 422 for a
 * reason the dialog implied was fine.
 *
 * A client rule TIGHTER than the server's refuses uploads that would have
 * worked; a looser one stays silent about ones that fail. So this mirrors.
 */
export const PROFILE_IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';

/** `PROFILE_IMAGE_MAX_BYTES` on the server — a constant there, so exact here. */
export const PROFILE_IMAGE_MAX_MB = 2;

/**
 * The profile-photo field: the picture on the record, a drop zone for a new
 * one, and a way to remove it.
 *
 * ## It picks; it does not upload
 *
 * Like `sa-uploader` underneath it, this component has no idea where bytes go.
 * It owns two controls the PARENT created — the file and the intent — and the
 * parent's `submit` is what calls an endpoint, because only the parent knows
 * whether the photo belongs to a user being administered (`/users/:id`) or to
 * the person signed in (`/auth`). Those are different routes with different
 * permissions, and a field that chose between them would have to know about
 * both.
 *
 * ## The intent is in the form; the `File` is not
 *
 * A FormStore decides whether a form is dirty — and therefore whether Save is
 * even enabled — by FLATTENING its value into dotted paths. A `File` is an
 * object whose properties all live on the prototype, so `Object.entries(file)`
 * is empty: flattening one produces no path at all, the diff sees nothing on
 * either side, and picking a picture would leave the form reading as untouched
 * with Save disabled. Two different `File`s also compare equal, both
 * stringifying to `{}`.
 *
 * So the form group holds `intentControl`, a plain string that diffs perfectly,
 * and `fileControl` is a standalone control the parent keeps a reference to.
 *
 * ## Previews are blobs, never a link to the endpoint
 *
 * Both photo endpoints are authenticated, so an `img src` pointing at one would
 * arrive with no bearer token — and the server serves every uploaded file as an
 * attachment rather than inline, because rendering uploaded bytes in the app's
 * own origin is how a stored-XSS lands. So `load` hands back a blob and this
 * shows an object url, which it releases on destroy.
 */
@Component({
  selector: 'app-profile-photo-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    FormFieldRegisterDirective,
    Uploader,
    Btn,
  ],
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4">
        <div class="flex items-center gap-4 rounded-lg border border-edge border-dashed bg-surface-2 p-3">
          @if (preview(); as src) {
            <img
              [src]="src"
              [attr.alt]="t('factory.users.fields.photo')"
              class="size-16 shrink-0 rounded-full object-cover"
            />
          } @else {
            <span
              class="flex size-16 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xl font-medium text-primary-700 dark:bg-primary-950 dark:text-primary-300"
            >
              {{ initial() }}
            </span>
          }

          <div class="min-w-0 flex-1">
            <div class="text-sm font-medium text-ink">{{ t('factory.users.fields.photo') }}</div>

            <!--
              One line saying what Save will actually do. A picture that changes
              on screen but not on the server is confusing without it —
              especially "remove", which leaves the circle showing the initial
              while the file is still there.
            -->
            <p class="mt-0.5 text-xs text-ink-secondary">
              @switch (intent()) {
                @case ('replace') {
                  {{ t('factory.users.photoWillReplace') }}
                }
                @case ('remove') {
                  {{ t('factory.users.photoWillRemove') }}
                }
                @default {
                  {{
                    hasPhoto()
                      ? t('factory.users.photoCurrent')
                      : t('factory.users.photoNoneHint')
                  }}
                }
              }
            </p>
          </div>

          @if (editable()) {
            @if (intent()) {
              <!-- Undo, so a mis-click is not a save-and-then-fix-it. -->
              <sa-btn variant="" icon="reload" (clicked)="keep()">
                {{ t('factory.users.photoKeep') }}
              </sa-btn>
            } @else if (hasPhoto()) {
              <sa-btn variant="" icon="delete" color="error" (clicked)="remove()">
                {{ t('common.remove') }}
              </sa-btn>
            }
          }
        </div>

        @if (editable()) {
          <!--
            The shared drop zone. It refuses the wrong type or an oversized file
            itself, with its own translated message. The accepted types and the
            size ceiling MIRROR the server's limits rather than inventing
            stricter ones: a client rule that is tighter refuses uploads which
            would have succeeded, and a looser one stays quiet about ones that
            fail.
          -->
          <sa-uploader
            [formControl]="fileControl()"
            [accept]="accept"
            [max_size]="maxMb"
            [label]="t('factory.users.choosePhoto')"
            [hint]="t('factory.users.photoHint', { max: maxMb })"
            [appFormFieldRegister]="intentControl()"
            [displayWith]="display"
          ></sa-uploader>
        }
      </div>
    </ng-container>
  `,
})
export class ProfilePhotoField {
  /**
   * The uploader's value. Created and held by the PARENT, because its `submit`
   * has to read the picked `File` and this component is gone by then.
   */
  readonly fileControl = input.required<FormControl<File | null>>();

  /** The parent form's `PhotoIntent` control — what makes the form dirty. */
  readonly intentControl = input.required<AbstractControl | null>();

  /** Whether the record already has a photo, so "remove" has something to do. */
  readonly hasPhoto = input(false);

  /** The letter shown when there is no picture — an avatar's usual fallback. */
  readonly initial = input('?');

  /** False renders the panel read-only (a system record, in the users form). */
  readonly editable = input(true);

  /**
   * How to fetch the stored photo's bytes, or null when there is nothing to
   * fetch. A function rather than a url: this component knows no endpoints, and
   * the two callers have different ones.
   */
  readonly load = input<(() => Observable<HttpResponse<Blob>>) | null>(null);

  protected readonly accept = PROFILE_IMAGE_ACCEPT;
  protected readonly maxMb = PROFILE_IMAGE_MAX_MB;

  private readonly storedPreview = signal<string | null>(null);

  /**
   * A MIRROR of `intentControl`'s value, never a second source of truth.
   *
   * The panel needs the intent as a signal to render from, and the form needs
   * it as a control so the save bar sees a change. Writing to both by hand
   * would be two facts free to disagree — and they would, the first time
   * somebody used the save bar's revert: the control would go back to `''`
   * while the panel went on saying the photo was about to be deleted. So
   * `setIntent` writes the CONTROL, and this follows it.
   */
  protected readonly intent = signal<PhotoIntent>('');

  /** The stored picture, unless it is on its way out. */
  protected readonly preview = computed(() =>
    this.intent() === 'remove' ? null : this.storedPreview(),
  );

  private readonly destroyRef = inject(DestroyRef);
  private fetched = false;
  private watchingFile = false;
  private watchingIntent = false;

  /**
   * The photo's entry on the change-stack. The control holds a token, so
   * without this it would read `photo: — → replace`.
   */
  protected readonly display = (value: unknown): string => {
    if (value === 'replace') return this.fileControl()?.value?.name ?? '…';
    if (value === 'remove') return '—';
    return this.hasPhoto() ? '✓' : '—';
  };

  constructor() {
    /*
     * Wired in an effect because both controls are required inputs and are not
     * available in the constructor; the flags keep each to one subscription
     * however often the effect re-runs.
     */
    effect(() => {
      // Picking a file is what sets the intent, and clearing the uploader is
      // what unsets it.
      const file = this.fileControl();
      if (file && !this.watchingFile) {
        this.watchingFile = true;
        file.valueChanges
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe((picked) => this.setIntent(picked ? 'replace' : ''));
      }

      // Follow the control wherever it goes, including a revert from the save
      // bar, which this component never hears about any other way.
      const intent = this.intentControl();
      if (intent && !this.watchingIntent) {
        this.watchingIntent = true;
        this.intent.set((intent.value as PhotoIntent) ?? '');
        intent.valueChanges
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe((value) => this.intent.set((value as PhotoIntent) ?? ''));
      }

      if (this.hasPhoto() && !this.fetched) {
        this.fetched = true;
        this.fetch();
      }
    });

    // Object urls are a document-lifetime resource; without this every open
    // leaks its picture for as long as the tab lives.
    this.destroyRef.onDestroy(() => this.release());
  }

  /** Marks the stored photo for deletion on save. */
  protected remove(): void {
    this.fileControl()?.reset(null, { emitEvent: false });
    this.setIntent('remove');
  }

  /** Puts the form back to "leave the photo alone". */
  protected keep(): void {
    this.fileControl()?.reset(null, { emitEvent: false });
    this.setIntent('');
  }

  /** Writes the CONTROL only; `intent` follows it through the subscription above. */
  private setIntent(intent: PhotoIntent): void {
    const control = this.intentControl();
    if (control) control.setValue(intent);
    // A panel with no control to write to still has to render something.
    else this.intent.set(intent);
  }

  /**
   * A failure is swallowed. The panel still renders — with the initial and
   * every control that matters — and a picture that would not load is not worth
   * an error message.
   */
  private fetch(): void {
    const load = this.load();
    if (!load) return;

    load()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (!response.body) return;
          this.release();
          this.storedPreview.set(URL.createObjectURL(response.body));
        },
        error: () => undefined,
      });
  }

  private release(): void {
    const url = this.storedPreview();
    if (url) URL.revokeObjectURL(url);
    this.storedPreview.set(null);
  }
}
