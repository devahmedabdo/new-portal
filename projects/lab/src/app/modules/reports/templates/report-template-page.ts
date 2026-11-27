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
import { FormsModule, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import {
  PartialTemplate,
  ReportLab,
  ReportPreview,
  ReportSettings,
  ReportTest,
  completeTemplate,
  labForPreview,
  previewTest,
  reportSettingsControls,
  reportSettingsPayload,
  reportSettingsValue,
  sampleReport,
} from '@lab-shared/reports';
import { Alert, Btn, Card, Option, SaControl, Select, Selection, Tab, Tabs, ToastService } from '@space/ui';
import { catchError, finalize, forkJoin, map, of, startWith, switchMap, tap } from 'rxjs';

import { LocalizedText, ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { LabProfileApi } from '../../lab-profile/data-access/lab-profile.api';
import { TestDefinitionsApi } from '../../test-catalog/data-access/test-catalog.api';
import { ReportTemplatesApi } from '../data-access/reports.api';
import {
  LabLetterhead,
  ReportTemplatePayload,
  ReportTemplateRow,
  ReportTemplateTest,
  templateTestIds,
  templateTests,
} from '../data-access/reports.models';

/** The record behind the form — FormStore exposes the form, not the row. */
interface TemplateHolder {
  row: WritableSignal<ReportTemplateRow | null>;
}
const TEMPLATE_HOLDER = new InjectionToken<TemplateHolder>('TEMPLATE_HOLDER');

/**
 * The report template designer (`/report-templates/:id`, `new` for a template
 * not yet saved) — API guide section 5.8.
 *
 * A template is the look of the RESULTS: which columns and signatures print,
 * the table colours, the paper and margins, and how printing treats the
 * header and footer. The header and footer themselves are the lab's letterhead
 * — designed once on `/report-letterhead` and shared by every template — so
 * here a template only decides whether it prints them.
 *
 * The preview is the report sheet over sample results, the lab's own profile
 * and letterhead, and the form as it stands: every edit shows before anything
 * is saved, and what it shows is what will print.
 *
 * Linking tests is its own section, not part of the form: each link is saved on
 * the spot and moves the test off any other template (the server enforces one
 * template per test), so the user is told which template a test leaves before
 * linking it. It needs a saved template, which is why a new one reopens at its
 * own URL after the first save.
 */
@Component({
  selector: 'app-report-template-page',
  templateUrl: './report-template-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    FormsModule,
    RouterLink,
    TranslocoDirective,
    HasPermDirective,
    LocalizedPipe,
    Card,
    Tabs,
    Tab,
    Form,
    FormSaveBar,
    SaControl,
    Selection,
    Select,
    Option,
    Btn,
    Alert,
    ReportSettings,
    ReportPreview,
  ],
  providers: [
    { provide: TEMPLATE_HOLDER, useFactory: (): TemplateHolder => ({ row: signal(null) }) },
    provideFormStore<ReportTemplateRow | null, ReportTemplateRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          isDefault: fb.control(false),
          header: fb.group({ show: fb.control(true) }),
          footer: fb.group({ show: fb.control(true) }),
          ...reportSettingsControls(fb),
        });
      },
      /*
       * `paramMap`, not `snapshot`: saving a new template navigates from
       * `/report-templates/new` to its own id, and the router reuses this page.
       */
      load: () => {
        const holder = inject(TEMPLATE_HOLDER);
        const api = inject(ReportTemplatesApi);
        return inject(ActivatedRoute).paramMap.pipe(
          map((params) => params.get('id')),
          switchMap((id) => (!id || id === 'new' ? of(null) : api.get(id))),
          tap((row) => holder.row.set(row)),
        );
      },
      toForm: (row) => {
        // A template saved before a block existed reads back with its defaults.
        const look = completeTemplate(row);
        return {
          id: row?._id ?? null,
          name: row?.name ?? { ar: '', en: '' },
          isDefault: row?.isDefault ?? false,
          header: { show: look.header.show },
          footer: { show: look.footer.show },
          ...reportSettingsValue(row),
        };
      },
      submit: (value) => {
        const v = value as {
          id: ObjectId | null;
          name: LocalizedText;
          isDefault: boolean;
          header: { show: boolean };
          footer: { show: boolean };
        } & Parameters<typeof reportSettingsPayload>[0];
        const api = inject(ReportTemplatesApi);
        const body: ReportTemplatePayload = {
          name: v.name,
          isDefault: v.isDefault,
          // Only the switches: the rest of the old header and footer seed the letterhead, untouched.
          header: { show: v.header.show },
          footer: { show: v.footer.show },
          ...reportSettingsPayload(v),
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.reportTemplates.saved',
      embedded: true,
    }),
  ],
})
export class ReportTemplatePage {
  protected readonly PERM = PERM;
  protected readonly store = inject(FormStoreProvider) as FormStore<ReportTemplateRow | null, unknown>;
  protected readonly form = this.store.form;

  private readonly holder = inject(TEMPLATE_HOLDER);
  private readonly api = inject(ReportTemplatesApi);
  private readonly testsApi = inject(TestDefinitionsApi);
  private readonly labProfileApi = inject(LabProfileApi);
  private readonly permissions = inject(PermissionsService);
  private readonly router = inject(Router);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly templateId = computed(() => this.holder.row()?._id ?? null);
  protected readonly isNew = computed(() => !this.templateId());

  /** The form as the preview reads it: every edit, before any save. */
  protected readonly formValue = toSignal(
    this.form.valueChanges.pipe(startWith(null), map(() => this.form.getRawValue())),
    { initialValue: this.form.getRawValue() },
  );
  protected readonly preview = computed(() => completeTemplate(this.formValue() as PartialTemplate));

  /** The lab's letterhead, which this template prints; the default until it loads. */
  protected readonly letterhead = signal<LabLetterhead | null>(null);
  /** The lab profile the reports will print, when this user may read it; sample details otherwise. */
  private readonly lab = signal<ReportLab | null>(null);

  /**
   * The analyses this template is bound to, drawn as report rows — so the
   * preview shows what this template will actually print. Empty until they
   * load, and for a template bound to none (the default one, which prints
   * everything else): the made-up blood count stands in then.
   */
  private readonly linkedPreview = signal<ReportTest[]>([]);
  protected readonly sample = computed(() => sampleReport(this.lab(), null, this.linkedPreview()));

  // ----- linked tests ---------------------------------------------------------

  protected readonly linked = signal<ReportTemplateTest[]>([]);
  protected readonly pickedTest = signal<ObjectId | null>(null);
  protected readonly linking = signal(false);
  private readonly allTemplates = signal<ReportTemplateRow[]>([]);

  /**
   * How many linked analyses the preview draws. Enough to show a heading over
   * several, and few enough that a template printing a whole department does
   * not open with a request per analysis.
   */
  private static readonly PREVIEW_TESTS = 3;

  /** Shown when the template prints more analyses than the preview draws. */
  protected readonly previewCount = computed(() =>
    Math.min(this.linked().length, ReportTemplatePage.PREVIEW_TESTS),
  );
  protected readonly previewsSome = computed(
    () => this.linked().length > ReportTemplatePage.PREVIEW_TESTS,
  );

  /** Test id → the name of the OTHER template that prints it today. */
  protected readonly printedElsewhere = computed(() => {
    const owners = new Map<ObjectId, LocalizedText>();
    for (const row of this.allTemplates()) {
      if (row._id === this.templateId()) continue;
      for (const id of templateTestIds(row)) owners.set(id, row.name);
    }
    return owners;
  });

  constructor() {
    effect(() => {
      const row = this.holder.row();
      untracked(() => {
        this.linked.set(templateTests(row));
        if (row) this.loadTemplates();
      });
    });

    /*
     * The preview follows the linked analyses: link one and the sheet redraws
     * over it, unlink the last and the made-up blood count comes back.
     *
     * Keyed on the ids so an unrelated change to the list — a name arriving
     * with the named read after a link — does not refetch what is already drawn.
     */
    let drawn = '';
    effect(() => {
      const ids = this.linked()
        .slice(0, ReportTemplatePage.PREVIEW_TESTS)
        .map((test) => test._id);
      const key = ids.join(',');
      if (key === drawn) return;
      drawn = key;
      untracked(() => this.drawLinkedTests(ids));
    });

    // A new template reopens at its own URL, where tests can be linked to it.
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      const row = saved as ReportTemplateRow | null;
      if (row?._id && this.isNew()) {
        void this.router.navigate(['/report-templates', row._id], { replaceUrl: true });
      }
    });

    this.api
      .letterhead()
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((letterhead) => this.letterhead.set(letterhead));

    if (this.permissions.has(PERM.labProfileView)) {
      this.labProfileApi
        .get()
        .pipe(
          catchError(() => of(null)),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((profile) => this.lab.set(profile ? labForPreview(profile) : null));
    }
  }

  protected isLinked(testId: ObjectId): boolean {
    return this.linked().some((test) => test._id === testId);
  }

  protected linkTest(): void {
    const id = this.templateId();
    const testId = this.pickedTest();
    if (!id || !testId || this.linking()) return;

    this.linking.set(true);
    this.api
      .addTest(id, testId)
      .pipe(
        // The link endpoint answers with bare ids; read back the named list.
        switchMap(() => this.api.get(id)),
        finalize(() => this.linking.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (row) => {
          this.linked.set(templateTests(row));
          this.pickedTest.set(null);
          this.loadTemplates();
          this.toast('lis.reportTemplates.tests.linked');
        },
        error: (error: unknown) => this.toastError(error),
      });
  }

  protected unlinkTest(test: ReportTemplateTest): void {
    const id = this.templateId();
    if (!id) return;

    this.api
      .removeTest(id, test._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.linked.update((tests) => tests.filter((linked) => linked._id !== test._id));
          this.loadTemplates();
          this.toast('lis.reportTemplates.tests.unlinked');
        },
        error: (error: unknown) => this.toastError(error),
      });
  }

  /**
   * Draws the linked analyses for the preview.
   *
   * Two reads each: the analysis itself for its category, method, sections and
   * note, and `/parameters` for its columns already composed with the reusable
   * definitions behind them — the units and intervals only that read resolves.
   * One that cannot be read is left out rather than emptying the preview.
   */
  private drawLinkedTests(ids: ObjectId[]): void {
    if (!ids.length) {
      this.linkedPreview.set([]);
      return;
    }

    forkJoin(
      ids.map((id) =>
        forkJoin({
          definition: this.testsApi.get(id),
          parameters: this.testsApi.parameters(id),
        }).pipe(
          map(({ definition, parameters }) => previewTest({ ...definition, parameters })),
          catchError(() => of(null)),
        ),
      ),
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((tests) => this.linkedPreview.set(tests.filter((test): test is ReportTest => !!test)));
  }

  private loadTemplates(): void {
    this.api
      .list({ limit: 100 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((page) => this.allTemplates.set(page.items));
  }

  private toast(key: string): void {
    this.toaster.show({ message: this.transloco.translate(key), icon: 'circle-check', type: 'success' });
  }

  private toastError(error: unknown): void {
    this.toaster.show({
      message: error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
      icon: 'circle-warning',
      type: 'error',
    });
  }
}
