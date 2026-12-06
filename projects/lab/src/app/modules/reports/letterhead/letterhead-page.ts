import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  WritableSignal,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import {
  LetterheadCustomFieldOption,
  LetterheadDesigner,
  REPORT_LANGUAGES,
  ReportLab,
  ReportLanguage,
  ReportPreview,
  ReportTemplateConfig,
  completeLetterhead,
  inlineImagesAsPicked,
  labForPreview,
  letterheadGroup,
  letterheadPayload,
  sampleReport,
  setLetterhead,
  signingElementsOf,
} from '@lab-shared/reports';
import { ConfirmService, ModalService, provideModal } from '@space/ui-modal';
import { Alert, Btn, Card, Option, Select } from '@space/ui';
import { catchError, map, of, startWith, tap } from 'rxjs';

import { PERM } from '../../../core/permissions/perm-keys';
import { LabProfileApi } from '../../lab-profile/data-access/lab-profile.api';
import { ReportTemplatesApi } from '../data-access/reports.api';
import { LabLetterhead } from '../data-access/reports.models';
import { LetterheadLibraryModal } from './letterhead-library-modal';

/** The letterhead as loaded — its rows cannot be patched in, so the page loads them itself. */
interface LetterheadHolder {
  row: WritableSignal<LabLetterhead | null>;
}
const LETTERHEAD_HOLDER = new InjectionToken<LetterheadHolder>('LETTERHEAD_HOLDER');

/**
 * The lab's letterhead (`/report-letterhead`) — the header and footer every
 * report template prints, designed once — and the language every report prints
 * its own words in.
 *
 * Opens on the letterhead the lab's reports print TODAY: the saved one, or,
 * before the first save, the one derived from its default template, which the
 * page says. Lab details — name, logo, contacts, and the fields the lab added to
 * its profile — come from the lab profile, so the preview reads the real profile
 * and the designer offers the lab's own fields when this user may read it.
 *
 * The rows and columns are FormArrays, which `patchValue` cannot grow, so the
 * loaded letterhead is set into the form once and that becomes the clean
 * baseline — the page must not open saying it has unsaved changes.
 */
@Component({
  selector: 'app-letterhead-page',
  templateUrl: './letterhead-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    HasPermDirective,
    Card,
    Alert,
    Btn,
    Select,
    Option,
    Form,
    FormSaveBar,
    LetterheadDesigner,
    ReportPreview,
  ],
  providers: [
    ...provideModal(),
    { provide: LETTERHEAD_HOLDER, useFactory: (): LetterheadHolder => ({ row: signal(null) }) },
    provideFormStore<LabLetterhead, LabLetterhead>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const group = letterheadGroup(fb);
        // Lab-wide, saved with the letterhead: what every report prints its own words in.
        group.addControl('language', fb.control<ReportLanguage>('en'));
        return group;
      },
      load: () => {
        const holder = inject(LETTERHEAD_HOLDER);
        return inject(ReportTemplatesApi)
          .letterhead()
          .pipe(tap((row) => holder.row.set(row)));
      },
      // Nothing to patch: the page sets the rows in once the load settles.
      toForm: () => ({}),
      submit: (value) =>
        inject(ReportTemplatesApi).saveLetterhead({
          ...letterheadPayload(value),
          language: (value as { language?: ReportLanguage }).language ?? 'en',
        }),
      successToastKey: 'lis.letterhead.saved',
      embedded: true,
    }),
  ],
})
export class LetterheadPage {
  protected readonly PERM = PERM;
  protected readonly store = inject(FormStoreProvider) as FormStore<LabLetterhead, LabLetterhead>;
  protected readonly form = this.store.form;
  protected readonly languages = REPORT_LANGUAGES;

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly holder = inject(LETTERHEAD_HOLDER);
  private readonly labProfileApi = inject(LabProfileApi);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly permissions = inject(PermissionsService);
  private readonly destroyRef = inject(DestroyRef);
  private seeded = false;

  /** False while the letterhead shown is still derived from the default template. */
  protected readonly saved = signal(true);

  /** The letterhead as the form holds it, for the preview. */
  protected readonly letterhead = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => letterheadPayload(this.form.getRawValue())),
    ),
    { initialValue: letterheadPayload(this.form.getRawValue()) },
  );

  /** The language chosen above the designer — the preview prints in it before it is saved. */
  private readonly language = toSignal(
    this.form.get('language')!.valueChanges.pipe(startWith(this.form.get('language')!.value)),
    { initialValue: 'en' as ReportLanguage },
  );

  /** The lab profile the reports print, when this user may read it; sample details otherwise. */
  private readonly lab = signal<ReportLab | null>(null);
  protected readonly sample = computed(() => ({
    ...sampleReport(this.lab()),
    language: (this.language() as ReportLanguage) ?? 'en',
  }));

  /**
   * The preview signs with what the letterhead PLACES. Whether a report is signed is each
   * template's switch (`showSignatures` / `showStamp`), and the sample report belongs to no
   * template — so a stamp put in the footer here was never drawn (found 2026-12-06). Turned on
   * for the placed elements only, the preview shows them where the letterhead puts them, and
   * nothing is added after the last analysis.
   */
  protected readonly signing = computed<Partial<ReportTemplateConfig>>(() => {
    const head = completeLetterhead(this.letterhead());
    const placed = new Set([...signingElementsOf(head.header), ...signingElementsOf(head.footer)]);
    return { body: { showSignatures: placed.has('signatures'), showStamp: placed.has('stamp') } } as Partial<ReportTemplateConfig>;
  });

  /** The fields the lab added to its profile, for the designer to place — none until the profile is read. */
  protected readonly customFields = signal<LetterheadCustomFieldOption[]>([]);

  /**
   * Takes a ready letterhead from the platform's library.
   *
   * The import has already replaced the lab's letterhead by the time this
   * returns, so the form is set from what came back rather than reloaded — and
   * marked saved, because it IS what the server now holds. A dirty form is
   * asked about first: the import would discard those edits without saying so.
   */
  protected openLibrary(): void {
    void this.confirmDiscard().then((ok) => {
      if (!ok) return;
      this.modals
        .open(LetterheadLibraryModal, {}, 'top')
        .closed.pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((imported) => {
          const row = imported as LabLetterhead | null | undefined;
          if (!row) return;
          this.holder.row.set(row);
          setLetterhead(this.form, this.fb, row);
          this.form.get('language')?.setValue(row.language ?? 'en');
          this.saved.set(true);
          this.store.markSaved();
        });
    });
  }

  private confirmDiscard(): Promise<boolean> {
    if (!this.store.dirty()) return Promise.resolve(true);
    return this.confirm.ask({
      titleKey: 'lis.letterhead.library.discardTitle',
      messageKey: 'lis.letterhead.library.discardMessage',
      color: 'warning',
    });
  }

  constructor() {
    inlineImagesAsPicked(this.form, this.destroyRef);

    effect(() => {
      if (this.seeded || this.store.status() !== 'loaded') return;
      const row = this.holder.row();
      if (!row) return;
      this.seeded = true;
      untracked(() => {
        setLetterhead(this.form, this.fb, row);
        this.form.get('language')?.setValue(row.language ?? 'en');
        this.saved.set(row.saved);
        // What was just loaded IS the saved state.
        this.store.markSaved();
      });
    });

    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.saved.set(true));

    if (this.permissions.has(PERM.labProfileView)) {
      this.labProfileApi
        .get()
        .pipe(
          catchError(() => of(null)),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((profile) => {
          this.lab.set(profile ? labForPreview(profile) : null);
          this.customFields.set((profile?.customFields ?? []).map(({ key, label, kind }) => ({ key, label, kind })));
        });
    }
  }
}
