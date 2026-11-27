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
import { FormGroup, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import {
  LetterheadDesigner,
  PLATFORM_SAMPLE_CUSTOM_FIELDS,
  PLATFORM_SAMPLE_LAB,
  ReportOutput,
  ReportPreview,
  completeTemplate,
  inlineImagesAsPicked,
  letterheadGroup,
  letterheadPayload,
  sampleReport,
  setLetterhead,
} from '@lab-shared/reports';
import { Alert, Btn, Card, SaControl, Selection } from '@space/ui';
import { combineLatest, map, of, startWith, switchMap, tap } from 'rxjs';

import { LocalizedText, ObjectId } from '../../../core/models/admin.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { copyCode, copyName } from '../copy-of';
import { TemplateLetterheadsApi } from '../data-access/letterheads.api';
import {
  TemplateLetterheadPayload,
  TemplateLetterheadRow,
} from '../data-access/letterheads.models';

/** The record behind the form — its letterhead rows cannot be patched in. */
interface LetterheadHolder {
  row: WritableSignal<TemplateLetterheadRow | null>;
}
const LETTERHEAD_HOLDER = new InjectionToken<LetterheadHolder>('LETTERHEAD_HOLDER');

interface LetterheadFormValue {
  id: ObjectId | null;
  name: LocalizedText;
  code: string;
  description: string;
  isActive: boolean;
  letterhead: unknown;
}

/**
 * The letterhead designer (`/catalogue/letterheads/:id`, `new` for one not
 * saved yet).
 *
 * The same `lab-letterhead-designer` a laboratory uses for its own letterhead,
 * over the same made-up report, so what the operator draws here is what a lab
 * gets. Only the header and footer: the tables, the paper and the printing
 * belong to a report design, and a letterhead that carried them would force a
 * laboratory to take a whole look to change its header.
 *
 * The letterhead's rows and columns are FormArrays, which `patchValue` cannot
 * grow, so a loaded letterhead is set into the form once and that becomes the
 * clean baseline — the page must not open claiming unsaved changes.
 * `paramMap`, not a snapshot: saving a new letterhead reopens this page at its id.
 */
@Component({
  selector: 'app-template-letterhead-page',
  templateUrl: './template-letterhead-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    HasPermDirective,
    Card,
    Form,
    FormSaveBar,
    SaControl,
    Selection,
    Alert,
    Btn,
    LetterheadDesigner,
    ReportPreview,
  ],
  providers: [
    { provide: LETTERHEAD_HOLDER, useFactory: (): LetterheadHolder => ({ row: signal(null) }) },
    provideFormStore<TemplateLetterheadRow | null, TemplateLetterheadRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          code: fb.control('', [Validators.required, Validators.pattern(/^[A-Za-z0-9_-]+$/)]),
          description: fb.control(''),
          isActive: fb.control(true),
          letterhead: letterheadGroup(fb),
        });
      },
      load: () => {
        const holder = inject(LETTERHEAD_HOLDER);
        const api = inject(TemplateLetterheadsApi);
        const route = inject(ActivatedRoute);
        // Both streams, not a snapshot: this page navigates to ITSELF when a
        // new letterhead is saved, and a copy arrives as a query param on `new`.
        return combineLatest([route.paramMap, route.queryParamMap]).pipe(
          map(([params, query]) => ({ id: params.get('id'), copyOf: query.get('copyOf') })),
          switchMap(({ id, copyOf }) => {
            if (id && id !== 'new') return api.get(id);
            if (!copyOf) return of(null);
            // A COPY is the create page opened over somebody else's data —
            // WITHOUT its id, so the save writes a second letterhead instead of
            // overwriting the one it was taken from.
            return api
              .get(copyOf)
              .pipe(map((row) => ({ ...row, _id: null }) as unknown as TemplateLetterheadRow));
          }),
          tap((row) => holder.row.set(row)),
        );
      },
      // The letterhead itself is set in by the page once the load settles.
      toForm: (row) => ({
        id: row?._id ?? null,
        name: row?.name ?? { ar: '', en: '' },
        code: row?.code ?? '',
        description: row?.description ?? '',
        isActive: row?.isActive !== false,
      }),
      submit: (value) => {
        const v = value as unknown as LetterheadFormValue;
        const api = inject(TemplateLetterheadsApi);
        const body: TemplateLetterheadPayload = {
          name: v.name,
          code: v.code.trim().toUpperCase(),
          description: v.description.trim() || null,
          isActive: v.isActive,
          letterhead: letterheadPayload(v.letterhead),
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'portal.catalogue.letterheads.saved',
      embedded: true,
    }),
  ],
})
export class TemplateLetterheadPage {
  protected readonly PERM = PERM;
  protected readonly store = inject(FormStoreProvider) as FormStore<
    TemplateLetterheadRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly letterheadForm = this.form.get('letterhead') as FormGroup;

  private readonly holder = inject(LETTERHEAD_HOLDER);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  /**
   * The loaded row whose letterhead is in the form — the router reuses this
   * page, so a second load has to re-seed. Compared by IDENTITY rather than by
   * id: a copy has no id, and neither has a blank new letterhead.
   */
  private seededRow: TemplateLetterheadRow | null | undefined;

  protected readonly isNew = computed(() => !this.holder.row()?._id);

  /** The form as the preview reads it: every edit, before any save. */
  private readonly value = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );
  protected readonly letterhead = computed(() =>
    letterheadPayload((this.value() as LetterheadFormValue).letterhead),
  );

  /**
   * A made-up report over the made-up lab: a letterhead belongs to no
   * laboratory, and the portal can read no profile. `PLATFORM_SAMPLE_LAB` fills
   * in the pictures a real lab uploads, so a logo or a stamp placed here
   * previews as something rather than as blank space.
   */
  protected readonly sample = sampleReport(PLATFORM_SAMPLE_LAB);

  /**
   * The profile fields the designer may place. Without them it hides the
   * `customField` element type altogether. A laboratory prints its OWN field
   * with the same key.
   */
  protected readonly customFields = PLATFORM_SAMPLE_CUSTOM_FIELDS;

  private readonly output = inject(ReportOutput);

  /**
   * The browser's print dialog, over the sheet the preview is drawing.
   *
   * A letterhead carries no page settings of its own — those belong to a report
   * design — so it prints on the default paper, which is what a header is
   * judged on anyway.
   */
  protected print(): void {
    this.output.printPreview(this.sample, completeTemplate(null), this.letterhead());
  }

  constructor() {
    inlineImagesAsPicked(this.form, this.destroyRef);

    effect(() => {
      if (this.store.status() !== 'loaded') return;
      const row = this.holder.row();
      if (row === this.seededRow) return;
      untracked(() => {
        this.seededRow = row;
        if (!row) return;
        setLetterhead(this.letterheadForm, this.fb, row.letterhead);

        if (!row._id) {
          // A copy: renamed and re-coded, because a code is unique and two
          // letterheads with one name are two nobody can tell apart. It also
          // leaves the form DIRTY, which is the truth — nothing is saved yet —
          // and is what keeps the save button enabled.
          this.form.patchValue({ name: copyName(row.name), code: copyCode(row.code) });
          return;
        }

        // What was just loaded IS the saved state.
        this.store.markSaved();
      });
    });

    // A new letterhead — or a copy — reopens at its own URL.
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      const row = saved as TemplateLetterheadRow | null;
      if (row?._id && !this.holder.row()?._id) {
        this.seededRow = row;
        this.holder.row.set(row);
        void this.router.navigate(['/catalogue/letterheads', row._id], {
          replaceUrl: true,
          // Dropped deliberately: the record exists now, and a reload of this
          // URL must not make a second copy of the letterhead it came from.
          queryParams: {},
        });
      }
    });
  }
}
