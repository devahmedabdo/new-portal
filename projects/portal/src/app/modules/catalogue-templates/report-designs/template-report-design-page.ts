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
import {
  FormControl,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import {
  Letterhead,
  LetterheadDesigner,
  PLATFORM_SAMPLE_CUSTOM_FIELDS,
  PLATFORM_SAMPLE_LAB,
  PartialTemplate,
  PreviewTestDefinition,
  ReportOutput,
  ReportPreview,
  ReportSettings,
  ReportTest,
  completeTemplate,
  inlineImagesAsPicked,
  letterheadGroup,
  letterheadPayload,
  reportSettingsControls,
  reportSettingsPayload,
  previewTest,
  reportSettingsValue,
  sampleReport,
  setLetterhead,
} from '@lab-shared/reports';
import { Alert, Btn, Card, Option, SaControl, Select, Selection, Tab, Tabs } from '@space/ui';
import {
  catchError,
  combineLatest,
  distinctUntilChanged,
  forkJoin,
  map,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';

import { LocalizedText, ObjectId } from '../../../core/models/admin.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { copyCode, copyName } from '../copy-of';
import { TemplateTestsApi } from '../data-access/catalogue-templates.api';
import { TemplateLetterheadsApi } from '../data-access/letterheads.api';
import { TemplateReportDesignsApi } from '../data-access/report-designs.api';
import {
  TemplateReportDesignPayload,
  TemplateReportDesignRow,
} from '../data-access/report-designs.models';

/** The record behind the form — its letterhead rows cannot be patched in. */
interface DesignHolder {
  row: WritableSignal<TemplateReportDesignRow | null>;
}
const DESIGN_HOLDER = new InjectionToken<DesignHolder>('DESIGN_HOLDER');

interface DesignFormValue {
  id: ObjectId | null;
  name: LocalizedText;
  code: string;
  description: string;
  isActive: boolean;
  letterheadId: ObjectId | null;
  overrideLetterhead: boolean;
  letterhead: unknown;
  body: Parameters<typeof reportSettingsPayload>[0]['body'];
  page: Parameters<typeof reportSettingsPayload>[0]['page'];
  print: Parameters<typeof reportSettingsPayload>[0]['print'];
}

/**
 * The report-design designer (`/catalogue/report-designs/:id`, `new` for one not
 * saved yet).
 *
 * A design is everything a laboratory's library offers to import: a letterhead
 * and a template's body, page and print settings. It is built with the same
 * `@lab-shared/reports` components a laboratory uses for its own letterhead and
 * templates, and previewed over the same made-up report, so what the operator
 * sees here is what a lab gets.
 *
 * The letterhead's rows and columns are FormArrays, which `patchValue` cannot
 * grow, so a loaded design's letterhead is set into the form once and that
 * becomes the clean baseline — the page must not open claiming unsaved changes.
 * `paramMap`, not a snapshot: saving a new design reopens this page at its id.
 */
@Component({
  selector: 'app-template-report-design-page',
  templateUrl: './template-report-design-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    HasPermDirective,
    Card,
    Tabs,
    Tab,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Selection,
    Alert,
    Btn,
    LetterheadDesigner,
    ReportSettings,
    ReportPreview,
  ],
  providers: [
    { provide: DESIGN_HOLDER, useFactory: (): DesignHolder => ({ row: signal(null) }) },
    provideFormStore<TemplateReportDesignRow | null, TemplateReportDesignRow>({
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
          // The library letterhead this design prints, and the switch that says
          // to print its own instead — see `preview` for the one rule both
          // this page and the server follow.
          letterheadId: fb.control<ObjectId | null>(null),
          overrideLetterhead: fb.control(false),
          letterhead: letterheadGroup(fb),
          ...reportSettingsControls(fb),
        });
      },
      load: () => {
        const holder = inject(DESIGN_HOLDER);
        const api = inject(TemplateReportDesignsApi);
        const route = inject(ActivatedRoute);
        // Both streams, not a snapshot: this page navigates to ITSELF when a
        // new design is saved, and a copy arrives as a query param on `new`.
        return combineLatest([route.paramMap, route.queryParamMap]).pipe(
          map(([params, query]) => ({ id: params.get('id'), copyOf: query.get('copyOf') })),
          switchMap(({ id, copyOf }) => {
            if (id && id !== 'new') return api.get(id);
            if (!copyOf) return of(null);
            // A COPY is the create page opened over somebody else's data —
            // WITHOUT its id, so the save writes a second design instead of
            // overwriting the one it was taken from. It is cheaper and safer
            // than a duplicate endpoint: the operator sees every field, and
            // renames and re-codes it before anything is written.
            return api
              .get(copyOf)
              .pipe(map((row) => ({ ...row, _id: null }) as unknown as TemplateReportDesignRow));
          }),
          tap((row) => holder.row.set(row)),
        );
      },
      // The letterhead is set in by the page once the load settles.
      toForm: (row) => ({
        id: row?._id ?? null,
        name: row?.name ?? { ar: '', en: '' },
        code: row?.code ?? '',
        description: row?.description ?? '',
        isActive: row?.isActive !== false,
        letterheadId: row?.letterheadId ?? null,
        overrideLetterhead: row?.overrideLetterhead === true,
        ...reportSettingsValue(row as PartialTemplate | null),
      }),
      submit: (value) => {
        const v = value as unknown as DesignFormValue;
        const api = inject(TemplateReportDesignsApi);
        const body: TemplateReportDesignPayload = {
          name: v.name,
          code: v.code.trim().toUpperCase(),
          description: v.description.trim() || null,
          isActive: v.isActive,
          letterheadId: v.letterheadId || null,
          overrideLetterhead: v.overrideLetterhead,
          // Sent whichever way the switch is set: the drawing is KEPT while the
          // library letterhead prints, so turning the override back on restores it.
          letterhead: letterheadPayload(v.letterhead),
          ...reportSettingsPayload(v),
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'portal.catalogue.reportDesigns.saved',
      embedded: true,
    }),
  ],
})
export class TemplateReportDesignPage {
  protected readonly PERM = PERM;

  /**
   * The browser's print dialog, over the sheet the preview is drawing and on
   * the paper this design chose — the one thing a screen cannot show, and the
   * reason a design is judged on paper before a laboratory takes it.
   */
  protected print(): void {
    this.output.printPreview(this.sample(), this.look(), this.letterhead());
  }
  protected readonly store = inject(FormStoreProvider) as FormStore<
    TemplateReportDesignRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly letterheadForm = this.form.get('letterhead') as FormGroup;

  private readonly holder = inject(DESIGN_HOLDER);
  private readonly letterheads = inject(TemplateLetterheadsApi);
  private readonly tests = inject(TemplateTestsApi);
  private readonly output = inject(ReportOutput);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  /**
   * The loaded row whose letterhead is in the form — the router reuses this
   * page, so a second load has to re-seed. Compared by IDENTITY rather than by
   * id: a copy has no id, and so does a blank new design.
   */
  private seededRow: TemplateReportDesignRow | null | undefined;

  protected readonly isNew = computed(() => !this.holder.row()?._id);

  /** The form as the preview reads it: every edit, before any save. */
  private readonly value = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );
  protected readonly look = computed(() => completeTemplate(this.value() as PartialTemplate));

  /** The library letterhead this design points at, for the preview to draw. */
  private readonly referenced = signal<Letterhead | null>(null);

  /** Whether the design's OWN letterhead is the one that prints. */
  protected readonly ownLetterhead = computed(() => {
    const v = this.value() as DesignFormValue;
    return v.overrideLetterhead || !v.letterheadId;
  });

  /**
   * What the preview draws — and it MUST be the same rule the server applies,
   * or the operator approves a header no laboratory will ever see. Mirrors
   * `resolveDesignLetterhead()` in
   * `libs/shared/src/catalogue-template/schemas/catalogue-template-report-design.schema.ts`:
   * the design's own block when it overrides or points at nothing, and the
   * library's otherwise.
   */
  protected readonly letterhead = computed(() => {
    const own = letterheadPayload((this.value() as DesignFormValue).letterhead);
    return this.ownLetterhead() ? own : (this.referenced() ?? own);
  });

  /**
   * The ANALYSES the preview draws, chosen by the operator — a design meant for
   * a urine analysis is judged over a urine analysis, not over the made-up
   * blood count.
   *
   * A control of its own, deliberately outside the form store: what is being
   * previewed is not part of the design, and putting it in the form would send
   * it to the server and make the page claim unsaved changes.
   */
  protected readonly previewPick = new FormControl<ObjectId[]>([], { nonNullable: true });

  /** Those analyses as a report draws them, or none for the made-up ones. */
  private readonly pickedTests = signal<ReportTest[]>([]);
  protected readonly previewBusy = signal(false);

  /**
   * A made-up report over the made-up lab: a design belongs to no laboratory,
   * and the portal can read no profile. `PLATFORM_SAMPLE_LAB` fills in the
   * pictures a real lab uploads — a logo element previewed as blank space
   * otherwise, which is not something an operator can judge a header by.
   *
   * The READINGS are made up either way: the platform has no results. What the
   * picked analyses bring is their real columns, units, intervals, sections and
   * note — which is what a layout is judged by.
   */
  protected readonly sample = computed(() =>
    sampleReport(PLATFORM_SAMPLE_LAB, null, this.pickedTests()),
  );

  /**
   * The profile fields the designer may place. Without them it hides the
   * `customField` element type altogether, so a platform design could not put a
   * QR code on a letterhead at all. A laboratory prints its OWN field with the
   * same key.
   */
  protected readonly customFields = PLATFORM_SAMPLE_CUSTOM_FIELDS;

  constructor() {
    inlineImagesAsPicked(this.form, this.destroyRef);

    // The picker gives an id; the preview needs the letterhead behind it. One
    // request per pick, and none at all for a design carrying its own.
    const letterheadId = this.form.get('letterheadId')!;
    letterheadId.valueChanges
      .pipe(
        startWith(letterheadId.value),
        map((id) => (id ? String(id) : '')),
        distinctUntilChanged(),
        // Caught INSIDE the switchMap: an error let through here would end the
        // subscription, and every later pick would silently stop updating the
        // preview. A letterhead that cannot be read previews as the design's own.
        switchMap((id) => (id ? this.letterheads.get(id).pipe(catchError(() => of(null))) : of(null))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((row) => this.referenced.set(row?.letterhead ?? null));

    effect(() => {
      if (this.store.status() !== 'loaded') return;
      const row = this.holder.row();
      if (row === this.seededRow) return;
      untracked(() => {
        this.seededRow = row;
        if (!row) return;
        setLetterhead(this.letterheadForm, this.fb, row.letterhead);

        if (!row._id) {
          // A copy: rename and re-code it, because a code is unique and two
          // designs with one name are two designs nobody can tell apart. This
          // also leaves the form DIRTY, which is the truth — nothing is saved
          // yet — and is what keeps the save button enabled.
          this.form.patchValue({ name: copyName(row.name), code: copyCode(row.code) });
          return;
        }

        // What was just loaded IS the saved state.
        this.store.markSaved();
      });
    });

    // The picked analyses, drawn. Two reads each — the analysis for its
    // category, sections and note, and its parameters for the columns composed
    // with the definitions behind them — and one that cannot be read is left
    // out rather than emptying the preview.
    this.previewPick.valueChanges
      .pipe(
        tap(() => this.previewBusy.set(true)),
        switchMap((ids) => {
          const picked = (ids ?? []).filter(Boolean);
          if (!picked.length) return of([] as (ReportTest | null)[]);
          return forkJoin(
            picked.map((id) =>
              forkJoin({
                definition: this.tests.get(id),
                parameters: this.tests.parameters(id),
              }).pipe(
                map(({ definition, parameters }) =>
                  previewTest({ ...definition, parameters } as PreviewTestDefinition),
                ),
                catchError(() => of(null)),
              ),
            ),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((drawn) => {
        this.pickedTests.set(drawn.filter((test): test is ReportTest => !!test));
        this.previewBusy.set(false);
      });

    // A new design — or a copy — reopens at its own URL.
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      const row = saved as TemplateReportDesignRow | null;
      if (row?._id && !this.holder.row()?._id) {
        this.seededRow = row;
        this.holder.row.set(row);
        void this.router.navigate(['/catalogue/report-designs', row._id], {
          replaceUrl: true,
          // Dropped deliberately: the record exists now, and a reload of this
          // URL must not make a second copy of the design it came from.
          queryParams: {},
        });
      }
    });
  }
}
