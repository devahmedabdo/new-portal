import { DatePipe } from '@angular/common';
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
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, FormGroup, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { LangService, LocalizedPipe, localize } from '@space/core-translate';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ConfirmService, ModalService, provideModal } from '@space/ui-modal';
import {
  Alert,
  Autocomplete,
  AutocompleteValue,
  Badge,
  Btn,
  Card,
  Icon,
  Option,
  SaControl,
  Select,
  Selection,
  StatusChanger,
  Statuses,
  ToastService,
} from '@space/ui';
import {
  catchError,
  combineLatest,
  debounceTime,
  distinctUntilChanged,
  forkJoin,
  map,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';

import {
  CYCLE_PHASES,
  DISCOUNT_TYPES,
  GENDERS,
  MENOPAUSAL_STATUSES,
  PAYMENT_METHODS,
  TRIMESTERS,
  Trimester,
  VISIT_PRIORITIES,
} from '../../../core/models/lis.enums';
import { ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { AgeFields } from '../../../shared/age-fields/age-fields';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { InvoiceRow, InvoiceSummary } from '../../accounting/data-access/accounting.models';
import { InvoicesApi, PaymentsApi } from '../../accounting/data-access/accounting.api';
import { PaymentRow, isPaymentCancelled } from '../../accounting/data-access/accounting.models';
import { InvoiceDetailModal } from '../../accounting/invoices/invoice-detail-modal';
import { ResultsApi } from '../../results/data-access/results.api';
import { AddTestsModal, AddTestsModalData } from '../modals/add-tests-modal';
import { VisitsApi } from '../data-access/visits.api';
import { VisitDocumentsPrinter } from '../print/visit-documents-printer';
import {
  DoctorFieldValue,
  InlinePatient,
  VisitItem,
  VisitPayload,
  VisitQuote,
  VisitQuoteLine,
  VisitRow,
  VisitUpdatePayload,
  canAddTests,
  canCancelVisit,
  canRemoveTest,
  doctorRef,
  doctorValue,
  hasEnteredResults,
  isHeldForLater,
  isVisitCancelled,
  sameDoctor,
  visitPatient,
} from '../data-access/visits.models';
import { TestPicker } from '../test-picker/test-picker';
import { PickerCatalogue } from '../test-picker/picker-catalogue';
import { ClinicalQuestions } from '../clinical-questions/clinical-questions';
import { recordedAnswers } from '../clinical-questions/clinical-summary';
import { ClinicalAnswer, ClinicalQuestion, answersFor, questionsAsked } from '@lab-shared/catalogue';
import { CurrentBranchService } from '../../../core/branch/current-branch.service';
import { VisitSettingsService } from '../../../core/settings/visit-settings';
import { PatientsApi } from '../../patients/data-access/patients.api';
import {
  PatientLookupRow,
  PossibleDuplicate,
  foldName,
  patientHint,
  phoneTail,
  possibleDuplicates,
} from './patient-match';
import {
  BillingValue,
  billingGroup,
  billingPreview,
  paymentLine,
  paymentLines,
  settleBilling,
  typedDiscount,
} from './visit-billing';

/** The visit being edited, its tests, and the patient's sex — the form holds only what may change. */
interface VisitHolder {
  visit: WritableSignal<VisitRow | null>;
  items: WritableSignal<VisitItem[]>;
  /** As the page knows it: decides which sample context can apply at all. */
  gender: WritableSignal<string | null>;
  /**
   * The operator has asked to correct the sample context of a visit that
   * already has results, knowing every one of them will be judged again. It is
   * on the holder because the `submit` factory — which has to send the
   * correction down a different endpoint — runs in the provider, where the
   * component's own signals are not in reach.
   */
  rejudge: WritableSignal<boolean>;
  /** How many results the last correction judged again — reported to the operator. */
  rejudged: WritableSignal<number>;
  /**
   * The clinical questions the visit's tests ask, as the page works them out —
   * on the holder because `submit` saves an answer for each of them.
   */
  questions: WritableSignal<readonly ClinicalQuestion[]>;
}
const VISIT_HOLDER = new InjectionToken<VisitHolder>('VISIT_HOLDER');

/** The fields that chose the reference interval — locked once results exist. */
const CONTEXT_FIELDS = ['pregnant', 'pregnancyTrimester', 'menopausalStatus', 'cyclePhase'] as const;

interface VisitFormValue {
  id: ObjectId | null;
  /** `existing` picks a registered patient; `new` registers one inline. */
  patientMode: 'existing' | 'new';
  patient: ObjectId | null;
  newPatient: {
    name: string;
    gender: string;
    dateOfBirth: string;
    phone: string;
    nationalId: string;
  };
  tests: ObjectId[];
  /** Of `tests`, the ones whose sample is not drawn now — offered where the laboratory collects on save. */
  collectLater: ObjectId[];
  priority: string;
  priceList: ObjectId | null;
  insuranceCompany: ObjectId | null;
  branch: ObjectId | null;
  doctor: DoctorFieldValue | null;
  notes: string | null;

  pregnant?: boolean;
  pregnancyTrimester?: Trimester | null;
  menopausalStatus?: string;
  cyclePhase?: string;

  clinicalAnswers: ClinicalAnswer[];

  /** The discount and what was paid — applied to the invoice after the save. */
  billing: BillingValue;
}

/**
 * The visit form, a page of its own — `/visits/new` and `/visits/:id/edit`
 * (API guide section 5.5).
 *
 * ## New
 *
 * The main transaction: creating a visit generates its code, one visit item per
 * test at the price list's rate, and an invoice with insurance coverage applied.
 * A patient can be registered inline, in the same transaction, so a rejected
 * visit never leaves a half-registered patient. `?patient=<id>` preselects one.
 * Tests are picked in the test picker — a searchable catalogue beside what is
 * picked — rather than a dropdown.
 *
 * ## Edit
 *
 * Only what a visit may still change: priority, the referring doctor, notes,
 * and the sample and clinical context. The patient, price list, insurance and
 * branch are shown, not offered — the results were judged against the patient
 * and the invoice was priced by the rest. Tests are added from here (each
 * priced, the invoice re-priced), and a test nothing has been done with yet can
 * be taken off again (the invoice re-priced the other way).
 *
 * ## The doctor
 *
 * One field that suggests doctors from the list as the name is typed
 * (`sa-autocomplete`). A picked doctor is sent as his id; a typed name is sent as
 * a name, which the server matches to a doctor already listed or registers. On
 * an edit the doctor is sent only when it changed, so an older visit's free-text
 * doctor stays as it was typed until somebody actually names one.
 *
 * ## The sample context
 *
 * Pregnancy, the trimester, cycle phase and menopausal status decide which
 * reference interval every result is judged against (section 13). None of them
 * can describe a man, so for a male patient the whole block is hidden and sent
 * empty; during a pregnancy the cycle phase and menopausal status are hidden and
 * cleared, and the trimester is asked for instead. Once any result is entered the
 * block is locked, read-only — the server refuses a change to it anyway.
 *
 * Saving opens the visit in the visits workspace. Prices are never previewed:
 * the invoice is priced server-side.
 */
@Component({
  selector: 'app-visit-form-page',
  templateUrl: './visit-form-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    HasPermDirective,
    LocalizedPipe,
    Card,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Selection,
    AgeFields,
    Autocomplete,
    Icon,
    Alert,
    Badge,
    Btn,
    MoneyPipe,
    DatePipe,
    StatusBadge,
    StatusChanger,
    TestPicker,
    ClinicalQuestions,
  ],
  providers: [
    ...provideModal(),
    {
      provide: VISIT_HOLDER,
      useFactory: (): VisitHolder => ({
        visit: signal(null),
        items: signal([]),
        gender: signal(null),
        rejudge: signal(false),
        rejudged: signal(0),
        questions: signal([]),
      }),
    },
    provideFormStore<VisitRow | null, VisitRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const route = inject(ActivatedRoute).snapshot;
        // A new visit needs a patient and tests; an edited one changes neither.
        const creating = !route.paramMap.get('id');
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          patientMode: fb.control<'existing' | 'new'>('existing'),
          // The one patient field: a picked registered patient, or a new one's name.
          // Never sent — it decides `patientMode`, `patient` and `newPatient.name`.
          patientSearch: fb.control<AutocompleteValue | null>(null, creating ? Validators.required : []),
          // Required-ness is swapped with the mode by the component, since only
          // one of the two patient inputs is live at a time.
          patient: fb.control<ObjectId | null>(
            route.queryParamMap.get('patient'),
            creating ? Validators.required : [],
          ),
          newPatient: fb.group({
            // One field: a patient's name is a proper noun, not a translation pair.
            name: fb.control(''),
            gender: fb.control(''),
            dateOfBirth: fb.control(''),
            phone: fb.control(''),
            nationalId: fb.control(''),
          }),

          // At least one test on a new visit — the backend rejects an empty list.
          tests: fb.control<ObjectId[]>(
            [],
            creating ? [Validators.required, Validators.minLength(1)] : [],
          ),
          // The picked tests whose sample is not drawn now — written by the test picker.
          collectLater: fb.control<ObjectId[]>([]),
          priority: fb.control<string>('normal', Validators.required),
          priceList: fb.control<ObjectId | null>(null),
          insuranceCompany: fb.control<ObjectId | null>(null),
          // A new visit starts on this device's branch (the header's chip); an edit keeps its own.
          branch: fb.control<ObjectId | null>(creating ? inject(CurrentBranchService).id() : null),
          // The text, and the id when it was picked from the list.
          doctor: fb.control<DoctorFieldValue | null>(null),
          notes: fb.control<string | null>(null),

          // ----- sample context: decides the reference interval -------------
          pregnant: fb.control(false),
          pregnancyTrimester: fb.control<Trimester | null>(null),
          menopausalStatus: fb.control(''),
          cyclePhase: fb.control(''),

          // ----- clinical context: recorded, not used for flagging ----------
          // The answers to what the visit's tests ask — see `app-clinical-questions`.
          clinicalAnswers: fb.control<ClinicalAnswer[]>([]),
          // No home-collection switch (the owner, 2026-12-03): it is never sent, so
          // a visit keeps what the server holds — false on a new one.

          // ----- the account: applied to the visit's invoice after the save ---
          billing: billingGroup(fb),
        });
      },
      /*
       * `paramMap`, not a snapshot: the router reuses this page from one edited
       * visit to the next.
       */
      load: () => {
        const holder = inject(VISIT_HOLDER);
        const api = inject(VisitsApi);
        return inject(ActivatedRoute).paramMap.pipe(
          map((params) => params.get('id')),
          switchMap((id) =>
            !id
              ? of(null)
              : forkJoin({ visit: api.get(id), items: api.items(id) }).pipe(
                  tap(({ visit, items }) => {
                    holder.visit.set(visit);
                    holder.items.set(items ?? []);
                  }),
                  map(({ visit }) => visit),
                ),
          ),
        );
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              priority: row.priority ?? 'normal',
              doctor: doctorValue(row),
              notes: row.notes ?? null,
              pregnant: Boolean(row.pregnant),
              pregnancyTrimester: row.pregnancyTrimester ?? null,
              menopausalStatus: row.menopausalStatus ?? '',
              cyclePhase: row.cyclePhase ?? '',
              clinicalAnswers: recordedAnswers(row),
            }
          : {},
      submit: (value) => {
        const v = value as unknown as VisitFormValue;
        const api = inject(VisitsApi);
        const holder = inject(VISIT_HOLDER);
        const billingApis = { invoices: inject(InvoicesApi), payments: inject(PaymentsApi) };
        const toaster = inject(ToastService);
        const transloco = inject(TranslocoService);
        // The visit is saved by then — say the money part was not, and let the save stand.
        // With the server's own reason: a 422 is not toasted anywhere else, and
        // "not recorded" alone gives nobody anything to fix.
        const billingFailed = (error: unknown) => {
          const reason = error instanceof ApiError ? error.message : '';
          toaster.show({
            icon: 'circle-warning',
            type: 'warning',
            message: transloco.translate('lis.visits.billing.failed') + (reason ? ' — ' + reason : ''),
          });
        };

        // What can apply at all: nothing of it for a man, and neither cycle phase
        // nor menopausal status beside a pregnancy — the server refuses both.
        const male = holder.gender() === 'male';
        const pregnant = !male && Boolean(v.pregnant);
        const notPregnant = !male && !pregnant;

        if (v.id) {
          /*
           * Only what a visit may change.
           *
           * The sample context goes with this save while no result exists.
           * Once one does, `PATCH /visits/:id` refuses a change to it — the
           * flags on those results came from the old context — so the
           * correction goes to `PATCH /results/visits/:id/sample-context`
           * instead, which writes it and judges every result again. That is
           * asked for explicitly on the screen; without it the context is left
           * out of the save entirely, exactly as before.
           */
          const contextLocked = hasEnteredResults(holder.items());
          const context = {
            pregnant,
            pregnancyTrimester: pregnant ? (v.pregnancyTrimester ?? null) : null,
            menopausalStatus: (notPregnant && v.menopausalStatus
              ? v.menopausalStatus
              : null) as VisitUpdatePayload['menopausalStatus'],
            cyclePhase: (notPregnant && v.cyclePhase
              ? v.cyclePhase
              : null) as VisitUpdatePayload['cyclePhase'],
          };
          const update: VisitUpdatePayload = {
            priority: v.priority as VisitUpdatePayload['priority'],
            // Only when it changed: an older visit's free text stays as typed.
            ...(sameDoctor(v.doctor, doctorValue(holder.visit()))
              ? {}
              : { doctor: doctorRef(v.doctor) }),
            notes: v.notes?.trim() || null,
            ...(contextLocked ? {} : context),
            clinicalAnswers: answersFor(holder.questions(), v.clinicalAnswers),
          };

          // The correction first: it can be refused (a verified result), and
          // saving the rest of the form over a refusal would leave the operator
          // thinking the context went with it.
          const visitId = v.id;
          const settle = (row: VisitRow) =>
            settleBilling(
              billingApis,
              { visitId, invoice: holder.visit()?.invoice ?? row?.invoice },
              v.billing,
              billingFailed,
            ).pipe(map(() => row));

          if (contextLocked && holder.rejudge()) {
            const results = inject(ResultsApi);
            const rejudged = signal(0);
            return results.changeSampleContext(visitId, context).pipe(
              tap((change) => rejudged.set(change?.rejudged ?? 0)),
              switchMap(() => api.update(visitId, update)),
              tap(() => holder.rejudged.set(rejudged())),
              switchMap(settle),
            );
          }

          return api.update(visitId, update).pipe(switchMap(settle));
        }

        const doctor = doctorRef(v.doctor);
        // Only tests of this save: the server refuses a held test that is not among them.
        const later = (v.collectLater ?? []).filter((id) => v.tests.includes(id));
        const body: VisitPayload = {
          patient: v.patientMode === 'new' ? toInlinePatient(v) : (v.patient as ObjectId),
          tests: v.tests,
          ...(later.length ? { collectLater: later } : {}),
          priority: v.priority as VisitPayload['priority'],
          priceList: v.priceList || null,
          insuranceCompany: v.insuranceCompany || null,
          branch: v.branch || null,
          ...(doctor ? { doctor } : {}),
          notes: v.notes || null,

          // Flags are computed from these, so send only what was actually
          // recorded: a blank select must not become a condition.
          pregnant,
          ...(pregnant && v.pregnancyTrimester ? { pregnancyTrimester: v.pregnancyTrimester } : {}),
          ...(notPregnant && v.menopausalStatus
            ? { menopausalStatus: v.menopausalStatus as VisitPayload['menopausalStatus'] }
            : {}),
          ...(notPregnant && v.cyclePhase
            ? { cyclePhase: v.cyclePhase as VisitPayload['cyclePhase'] }
            : {}),

          clinicalAnswers: answersFor(holder.questions(), v.clinicalAnswers),
        };
        return api.create(body).pipe(
          switchMap((row) =>
            settleBilling(
              billingApis,
              { visitId: row._id, invoice: row.invoice },
              v.billing,
              billingFailed,
            ).pipe(map(() => row)),
          ),
        );
      },
      successToastKey: 'lis.visits.saved',
      embedded: true,
    }),
  ],
})
export class VisitFormPage {
  protected readonly PERM = PERM;
  protected readonly store = inject(FormStoreProvider) as FormStore<VisitRow | null, VisitRow>;
  protected readonly form = this.store.form;

  protected readonly menopausalStatuses = MENOPAUSAL_STATUSES;
  protected readonly cyclePhases = CYCLE_PHASES;
  protected readonly canAddTests = canAddTests;
  protected readonly canRemoveTest = canRemoveTest;
  protected readonly isHeldForLater = isHeldForLater;

  private readonly holder = inject(VISIT_HOLDER);
  private readonly api = inject(VisitsApi);
  private readonly invoicesApi = inject(InvoicesApi);
  private readonly paymentsApi = inject(PaymentsApi);
  private readonly langService = inject(LangService);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly patientsApi = inject(PatientsApi);
  private readonly documents = inject(VisitDocumentsPrinter);

  /** Set on `/visits/:id/edit`; a new visit has none until it is saved. */
  protected readonly editing = !!inject(ActivatedRoute).snapshot.paramMap.get('id');

  protected readonly visit = this.holder.visit;
  protected readonly items = this.holder.items;
  /** A cancelled visit is shown, never saved: the server refuses every edit to one. */
  protected readonly cancelled = computed(() => isVisitCancelled(this.visit()));
  protected readonly canCancel = computed(() => this.editing && canCancelVisit(this.visit(), this.items()));
  protected readonly patient = computed(() => visitPatient(this.visit()));
  protected readonly insuranceName = computed(() => {
    const company = this.visit()?.insuranceCompany;
    return company && typeof company !== 'string' ? company.name : null;
  });
  protected readonly branch = computed(() => {
    const branch = this.visit()?.branch;
    return branch && typeof branch !== 'string' ? branch : null;
  });

  /**
   * What the visit will cost, as the SERVER prices it.
   *
   * Reception could not see a price at all until the visit was saved, which left
   * the price list and the insurance company two fields with no visible effect
   * and a patient's "how much?" answered from the catalogue by hand. Quoted on
   * the server rather than multiplied here: the rate comes off the price list,
   * falls back to the test's own price, and the insurance company's share comes
   * off the subtotal — three rules that a screen computing its own total would
   * quietly drift out of step with, while being the figure people believe.
   *
   * `null` until the first answer, and left as it was while a re-quote is in
   * flight so the panel does not blink between two totals.
   */
  protected readonly quote = signal<VisitQuote | null>(null);
  protected readonly quoting = signal(false);

  /**
   * The visit's invoice, on an edit — the only place the figures include what a
   * cashier has since done: a discount, and what has been paid. Silently absent
   * for a user without `invoices:view`, which is why the tests' own total is
   * shown beside it and not instead of it.
   */
  protected readonly invoice = signal<InvoiceRow | null>(null);
  /** What has been paid against that invoice, newest first. */
  protected readonly payments = signal<PaymentRow[]>([]);
  protected readonly isPaymentCancelled = isPaymentCancelled;

  // ----- the account panel ---------------------------------------------------
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly discountTypes = DISCOUNT_TYPES;
  protected readonly paymentMethods = PAYMENT_METHODS;
  protected readonly billing = this.form.get('billing') as FormGroup;
  /**
   * What prices the visit — drawn at the top of the ACCOUNT card on a new
   * visit, where the money is. Bound by instance: that card is the `billing`
   * group, and a `formControlName` inside it would look for them there.
   */
  protected readonly priceListControl = this.form.get('priceList') as FormControl<ObjectId | null>;
  protected readonly insuranceControl = this.form.get('insuranceCompany') as FormControl<ObjectId | null>;
  protected readonly paymentLines = paymentLines(this.billing);
  private readonly billingValue = toSignal(this.billing.valueChanges, {
    initialValue: this.billing.getRawValue(),
  });

  /**
   * On an edit with a discount typed: what that discount would leave on the
   * invoice, as the server works it out (`POST /invoices/:id/discount/preview`).
   * Kept while the next one is asked for, like the quote, so the panel does not
   * blink; `quoting` says it is being refreshed.
   */
  protected readonly discountPreview = signal<InvoiceSummary | null>(null);

  /**
   * What the patient owes and what is left, as the lines are typed. What is
   * OWED always comes off the server — the quote on a new visit (which is sent
   * the discount), the invoice on an existing one, or its discount preview once
   * a discount is typed — because with tax on a discount changes the tax too.
   * Null until the figure it needs has arrived.
   */
  protected readonly billingFigures = computed(() => {
    const value = this.billingValue() as Partial<BillingValue>;
    const base = this.editing
      ? typedDiscount(value)
        ? this.discountPreview()
        : this.invoice()
      : this.quote();
    return base ? billingPreview(base, value) : null;
  });

  /**
   * Whether the panel applies at all: always on a new visit; on an existing one
   * while its invoice can still take money — a paid or cancelled invoice
   * refuses both a discount and a payment.
   */
  protected readonly billingOpen = computed(() => {
    if (!this.editing) return true;
    const invoice = this.invoice();
    return !!invoice && invoice.status !== 'cancelled' && invoice.status !== 'paid';
  });

  protected addPaymentLine(): void {
    this.paymentLines.push(paymentLine(this.fb));
  }

  protected removePaymentLine(index: number): void {
    this.paymentLines.removeAt(index);
    if (!this.paymentLines.length) this.addPaymentLine();
  }

  /** Put what is still owed into a line — the common case, one press. */
  protected payInFull(index: number): void {
    const figures = this.billingFigures();
    const line = this.paymentLines.at(index);
    if (!figures || !line) return;
    const own = Number(line.get('amount')?.value) || 0;
    line.get('amount')?.setValue(Math.max(0, Math.round((figures.remaining + own) * 100) / 100));
  }

  /** What the visit's tests come to, from the prices snapshotted onto the items. */
  protected readonly itemsTotal = computed(() =>
    this.items().reduce((sum, item) => sum + (item.price ?? 0), 0),
  );

  /** Results were flagged against the context — so a change has to re-judge them. */
  protected readonly contextLocked = computed(
    () => this.editing && hasEnteredResults(this.items()),
  );

  /**
   * The operator has asked to correct the context anyway.
   *
   * Asked for on the screen rather than confirmed in a dialog, and it is what
   * unlocks the fields: the consequence — every result on this visit judged
   * again — is written beside the switch, where it is read before the fields can
   * be touched rather than after they have been filled in.
   */
  protected readonly rejudge = this.holder.rejudge;

  /** Reported after the save: how many results the correction judged again. */
  protected readonly rejudged = this.holder.rejudged;

  /** The new visit's tests, written by the test picker. */
  protected readonly testsControl = this.form.get('tests') as AbstractControl<ObjectId[] | null>;
  /**
   * The picked tests whose sample is not drawn now — offered only where the
   * laboratory collects a visit's samples on save (`hideCollect`); elsewhere
   * «collect samples» already draws only what is ticked.
   */
  private readonly laterControl = this.form.get('collectLater') as AbstractControl<ObjectId[] | null>;
  private readonly visitSettings = inject(VisitSettingsService);
  protected readonly laterOffered = computed(() =>
    this.visitSettings.settings().hideCollect ? this.laterControl : null,
  );

  /** Each active test's clinical questions, from the catalogue the picker keeps. */
  private readonly questionsByTest = toSignal(
    inject(PickerCatalogue)
      .tests()
      .pipe(
        map((tests) => new Map(tests.map((test) => [test._id, test.clinicalQuestions ?? []]))),
        catchError(() => of(new Map<ObjectId, string[]>())),
      ),
    { initialValue: new Map<ObjectId, string[]>() },
  );
  private readonly pickedTests = toSignal(
    this.testsControl.valueChanges.pipe(startWith(this.testsControl.value)),
    { initialValue: this.testsControl.value },
  );

  /**
   * What the clinical card asks: every question the visit's tests ask — the
   * ones being picked, or the visit's own — once each, and any it has already
   * answered, so nothing recorded disappears when its test is taken off.
   */
  protected readonly clinicalQuestions = computed(() => {
    const tests = this.editing ? this.items().map((item) => item.test._id) : (this.pickedTests() ?? []);
    const byTest = this.questionsByTest();
    return questionsAsked(
      tests.map((id) => byTest.get(id)),
      this.editing ? recordedAnswers(this.visit()).map((answer) => answer.key) : [],
    );
  });

  /** The inline patient's date of birth — written by the age boxes and the picker alike. */
  protected readonly dateOfBirthControl = this.form.get('newPatient.dateOfBirth') as FormControl<string>;

  /** The active language, so anything built with `translate()` is rebuilt when it changes. */
  private readonly lang = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });

  protected readonly patientMode = signal<'existing' | 'new'>('existing');
  protected readonly registeringPatient = computed(() => this.patientMode() === 'new');

  /** The trimester only means something while `pregnant` is on — and the cycle only while it is off. */
  protected readonly pregnant = signal(false);

  /**
   * The registered patient the patient field names — picked from its
   * suggestions, or the one a link opened the form for. Its row carries the
   * patient's sex, and the code, phone and age shown under the field.
   */
  protected readonly pickedPatient = signal<PatientLookupRow | null>(null);
  private readonly newPatientGender = toSignal(
    this.form.get('newPatient.gender')!.valueChanges.pipe(
      startWith(this.form.get('newPatient.gender')!.value),
    ),
    { initialValue: '' },
  );

  /** The patient's sex, from wherever this page knows it. */
  protected readonly patientGender = computed<string | null>(() => {
    if (this.editing) return visitPatient(this.visit())?.gender ?? null;
    if (this.registeringPatient()) return (this.newPatientGender() as string) || null;
    return this.pickedPatient()?.gender ?? null;
  });

  /** The line under each patient suggestion: code · phone · age. A field, so the input keeps one function. */
  protected readonly patientHint = (row: PatientLookupRow): string =>
    patientHint(row, this.langService.lang() === 'ar' ? 'ar' : 'en');

  /**
   * Registered patients who may be the one being typed in as new — the same
   * name as meant, or the same number. A hint to pick them instead, never a
   * refusal: a family shares a phone, and two people share a name.
   */
  protected readonly duplicates = signal<PossibleDuplicate[]>([]);
  protected readonly isMale = computed(() => this.patientGender() === 'male');

  /**
   * The trimester as three buttons.
   *
   * Rebuilt when the language changes and not otherwise: `statuses` is an
   * INPUT, and a fresh array on every change-detection pass would write it
   * again on every pass.
   */
  protected readonly trimesterStatuses = computed<Statuses[]>(() => {
    this.lang();
    return TRIMESTERS.map((n) => ({
      id: n,
      name: this.transloco.translate(`lis.visitContext.trimesterN.${n}`),
      class: 'primary' as const,
    }));
  });

  /** A new patient's sex, as buttons across the row — two options need no dropdown. */
  protected readonly genderStatuses = computed<Statuses[]>(() => {
    this.lang();
    return GENDERS.map((gender) => ({
      id: gender,
      name: this.transloco.translate(`lis.gender.${gender}`),
      class: 'primary' as const,
    }));
  });

  /** The visit's priority as buttons, coloured by how urgent each is. */
  protected readonly priorityStatuses = computed<Statuses[]>(() => {
    this.lang();
    const tone = { normal: 'primary', urgent: 'warning', critical: 'error' } as const;
    return VISIT_PRIORITIES.map((priority) => ({
      id: priority,
      name: this.transloco.translate(`lis.priority.${priority}`),
      class: tone[priority],
    }));
  });

  /** An older visit recorded weeks, not a trimester: said beside the trimester buttons. */
  protected readonly recordedWeeks = computed(() => {
    const visit = this.visit();
    return visit?.pregnant && !visit.pregnancyTrimester && visit.pregnancyWeeks
      ? visit.pregnancyWeeks
      : null;
  });

  constructor() {
    // What `submit` saves an answer for: the questions on screen, as they are now.
    effect(() => this.holder.questions.set(this.clinicalQuestions()));

    if (!this.editing) this.followPatientField();

    /*
     * The server refuses a payment above what is owed and a percentage over
     * 100, and by then the visit is saved — so both are stopped HERE, as an
     * error on the panel that keeps the form from saving at all.
     */
    effect(() => {
      const figures = this.billingFigures();
      const value = this.billingValue() as Partial<BillingValue>;
      const overpaid = !!figures && figures.remaining < -0.005;
      const overPercent = value?.discountType === 'percentage' && (Number(value?.discountValue) || 0) > 100;
      const errors = {
        ...(overpaid ? { overpaid: true } : {}),
        ...(overPercent ? { percentOver100: true } : {}),
      };
      this.billing.setErrors(Object.keys(errors).length ? errors : null);
    });

    this.form
      .get('pregnant')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value: boolean | null) => {
        this.pregnant.set(!!value);
        if (this.contextLocked()) return;
        if (value) {
          // Neither applies during a pregnancy.
          this.form.patchValue({ menopausalStatus: '', cyclePhase: '' });
        } else {
          // A stale trimester must not ride along and put the visit in one.
          this.form.get('pregnancyTrimester')?.setValue(null);
        }
      });

    // A man has no female context: cleared the moment the page knows he is one.
    effect(() => {
      const gender = this.patientGender();
      untracked(() => {
        this.holder.gender.set(gender);
        if (gender === 'male' && !this.contextLocked()) {
          this.form.patchValue({
            pregnant: false,
            pregnancyTrimester: null,
            menopausalStatus: '',
            cyclePhase: '',
          });
        }
      });
    });

    // Locked context is read-only, and — disabled — not part of the save. Until
    // the operator asks to correct it, which re-judges every result on the visit.
    effect(() => {
      const locked = this.contextLocked() && !this.rejudge();
      untracked(() => {
        for (const field of CONTEXT_FIELDS) {
          const control = this.form.get(field);
          if (locked) control?.disable({ emitEvent: false });
          else control?.enable({ emitEvent: false });
        }
      });
    });

    // ----- the price -------------------------------------------------------
    // On an edit the figures come off the invoice, which exists: looked up as
    // soon as the page knows which visit it is on, and again whenever the tests
    // change, because adding or removing one re-prices it server-side.
    effect(() => {
      const id = this.visit()?._id;
      untracked(() => {
        if (id) this.loadInvoice(id);
      });
    });

    if (this.editing) {
      // A discount typed against the existing invoice is priced by the server,
      // from the invoice's own snapshotted lines — asked again when the invoice
      // itself changes (a test added or taken off re-prices it).
      combineLatest([
        toObservable(this.invoice),
        this.billing.valueChanges.pipe(
          startWith(this.billing.getRawValue()),
          map(() => typedDiscount(this.billing.getRawValue() as BillingValue)),
          distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        ),
      ])
        .pipe(
          tap(([invoice, discount]) => this.quoting.set(!!invoice && !!discount)),
          debounceTime(300),
          switchMap(([invoice, discount]) =>
            invoice && discount
              ? this.invoicesApi.previewDiscount(invoice._id, discount).pipe(catchError(() => of(null)))
              : of(null),
          ),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((preview) => {
          this.quoting.set(false);
          this.discountPreview.set(preview);
        });
    }

    if (!this.editing) {
      // One quote per settled change of the fields it depends on. The
      // debounce is what keeps a basket being filled from asking for a quote per
      // click, and `distinctUntilChanged` stops the re-quote a patched form
      // value would otherwise trigger with the same basket. The discount typed
      // on the account panel goes with it: with tax on, only the server can say
      // what a discount leaves the patient to pay.
      this.form.valueChanges
        .pipe(
          startWith(this.form.getRawValue()),
          map(() => ({
            tests: (this.form.get('tests')?.value ?? []) as ObjectId[],
            priceList: (this.form.get('priceList')?.value ?? null) as ObjectId | null,
            insuranceCompany: (this.form.get('insuranceCompany')?.value ?? null) as ObjectId | null,
            ...typedDiscount(this.billing.getRawValue() as BillingValue),
          })),
          distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
          tap(() => this.quoting.set(true)),
          debounceTime(300),
          switchMap((body) =>
            // A refusal leaves the panel empty rather than showing a stale
            // total: a price nobody can vouch for is worse than none.
            this.api.quote(body).pipe(catchError(() => of(null))),
          ),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((quote) => {
          this.quoting.set(false);
          this.quote.set(quote);
        });
    }

    // A saved visit opens in the visits workspace — on a new one, the next step
    // is always collecting samples for the items it just generated.
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((visit) => {
      // Say what the correction did: a save that silently re-flagged eleven
      // results is the same screen as one that changed nothing.
      const rejudged = this.rejudged();
      if (rejudged) {
        this.toaster.show({
          icon: 'circle-check',
          type: 'success',
          header: this.transloco.translate('lis.visitContext.rejudged'),
          message: this.transloco.translate('lis.visitContext.rejudgedCount', { count: rejudged }),
        });
        this.rejudged.set(0);
      }
      // A NEW visit: its job order and the client's invoice, where the laboratory prints them on save.
      if (visit?._id && !this.editing) this.documents.afterCreate(visit._id);
      if (visit?._id) void this.router.navigate(['/visits'], { queryParams: { selected: visit._id } });
    });
  }

  /**
   * The visit's invoice, looked up by the visit — `GET /invoices?visit=<id>`,
   * `visit` being one of the invoice list's filterable fields. A failure is
   * swallowed: no permission for invoices is a perfectly ordinary account, and
   * the tests' own total is shown either way.
   */
  private loadInvoice(visitId: ObjectId): void {
    this.invoicesApi
      .list({ columns: { visit: visitId } })
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((page) => {
        const invoice = page?.items?.[0] ?? null;
        this.invoice.set(invoice);
        if (invoice) this.loadPayments(invoice._id);
      });
  }

  /**
   * The payments against the visit's invoice — `GET /payments?invoice=<id>`.
   * Swallowed like the invoice: an account without `payments:view` still sees
   * the paid and remaining figures, which come off the invoice itself.
   */
  private loadPayments(invoiceId: ObjectId): void {
    this.paymentsApi
      .list({ columns: { invoice: invoiceId } })
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((page) => this.payments.set(page?.items ?? []));
  }

  /**
   * Take a payment on this visit — the invoice's own cashier modal, which also
   * splits a payment across methods and applies a discount. Whatever it did,
   * the figures and the list are read again when it closes.
   */
  protected takePayment(): void {
    const invoice = this.invoice();
    const visit = this.visit();
    if (!invoice || !visit) return;
    this.modals
      .open(InvoiceDetailModal, { data: { invoiceId: invoice._id } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadInvoice(visit._id));
  }

  /**
   * Cancel a payment taken on this visit — by mistake, or handed back at the
   * counter. The server keeps it, marked, and recounts the invoice from the
   * payments still standing, so the invoice and the list are read again and the
   * amount shows as owed. A refusal (a closed day) stays on the dialog.
   */
  protected cancelPayment(payment: PaymentRow): void {
    const visit = this.visit();
    if (!visit || isPaymentCancelled(payment)) return;
    void this.confirm
      .ask({
        titleKey: 'lis.payments.cancelTitle',
        messageKey: 'lis.payments.cancelMessage',
        confirmKey: 'lis.payments.cancel',
        color: 'error',
        action: () => this.paymentsApi.cancel(payment._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          type: 'error',
          message: this.transloco.translate('lis.payments.cancelled'),
        });
        this.loadInvoice(visit._id);
      });
  }

  /**
   * A quoted line's test name, localized — or its id, for a test the catalogue
   * could not name (deleted between the pick and the quote). Never blank: a row
   * with a price and no name reads as a charge for nothing.
   */
  protected quoteTestName(line: VisitQuoteLine): string {
    const test = line.test;
    if (!test || typeof test === 'string') return String(test ?? '');
    return localize(test.name, this.langService.lang() as 'ar' | 'en') || test.code;
  }

  /**
   * Cancel the visit and its invoice. Here because this is where its payments
   * are: a visit whose invoice holds any is refused until each is cancelled
   * (the dialog says so), and the list above offers exactly that. Once
   * cancelled, back to the visit in the workspace, which shows it cancelled.
   */
  protected cancelVisit(): void {
    const visit = this.visit();
    if (!visit || !canCancelVisit(visit, this.items())) return;
    void this.confirm
      .ask({
        titleKey: 'lis.visits.cancel.title',
        messageKey: 'lis.visits.cancel.message',
        confirmKey: 'lis.visits.cancel.action',
        color: 'error',
        icon: 'unavailable',
        action: () => this.api.cancel(visit._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'unavailable',
          type: 'error',
          message: this.transloco.translate('lis.visits.cancel.done'),
        });
        void this.router.navigate(['/visits'], { queryParams: { selected: visit._id } });
      });
  }

  /** Where "back" goes: the visit in the workspace when there is one, else the list. */
  protected backQuery(): Record<string, string> {
    const id = this.visit()?._id;
    return id ? { selected: id } : {};
  }

  /**
   * ONE patient field (the owner, 2026-11-29), as the doctor's is: typing
   * suggests registered patients by name, phone or code — the server folds
   * «احمد» and «أحمد» together — and a name nobody has is a NEW patient, whose
   * other fields open under it with the name already in. The mode the save reads
   * (`patientMode`) follows the field rather than two buttons:
   *
   *   - a picked suggestion → that patient (`patient` is its id);
   *   - typed text no suggestion was picked for → a new patient by that name;
   *   - empty → neither, and the field asks for one.
   *
   * While a new patient is typed in, registered ones with the same name or the
   * same number are named under it (`duplicates`), with a button to use one —
   * the duplicate the two buttons let reception register without seeing.
   */
  private followPatientField(): void {
    const search = this.form.get('patientSearch') as FormControl<AutocompleteValue | null>;
    const patient = this.form.get('patient')!;
    const name = this.form.get('newPatient.name')!;
    const phone = this.form.get('newPatient.phone')!;

    search.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      if (value?._id) {
        if (this.patientMode() !== 'existing') this.setPatientMode('existing');
        patient.setValue(value._id);
        // A different patient than the row in hand: `(picked)` brings the new one right after.
        if (this.pickedPatient()?._id !== value._id) this.pickedPatient.set(null);
        this.duplicates.set([]);
      } else if (value?.label?.trim()) {
        if (this.patientMode() !== 'new') this.setPatientMode('new');
        name.setValue(value.label.trim());
        this.pickedPatient.set(null);
      } else {
        if (this.patientMode() !== 'existing') this.setPatientMode('existing');
        patient.setValue(null);
        this.pickedPatient.set(null);
        this.duplicates.set([]);
      }
    });

    combineLatest([name.valueChanges.pipe(startWith(name.value)), phone.valueChanges.pipe(startWith(phone.value))])
      .pipe(
        debounceTime(400),
        map(([typedName, typedPhone]) => [String(typedName ?? ''), String(typedPhone ?? '')] as const),
        distinctUntilChanged((a, b) => a[0] === b[0] && a[1] === b[1]),
        switchMap(([typedName, typedPhone]) => {
          if (this.patientMode() !== 'new') return of([]);
          const tail = phoneTail(typedPhone);
          const byName = foldName(typedName).length >= 3 ? this.patientsApi.lookup(typedName.trim()) : of([]);
          const byPhone = tail ? this.patientsApi.lookup(tail) : of([]);
          return forkJoin([byName, byPhone]).pipe(
            map(([named, numbered]) =>
              possibleDuplicates(typedName, typedPhone, [...named, ...numbered] as unknown as PatientLookupRow[]),
            ),
            // A failed check says nothing: it is a hint, and the save does not wait for it.
            catchError(() => of([])),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((found) => this.duplicates.set(this.patientMode() === 'new' ? found : []));

    // Opened from a patient's page (`?patient=<id>`): the field names them.
    const linked = this.form.get('patient')?.value as ObjectId | null;
    if (linked) {
      this.patientsApi
        .get(linked)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (row) => {
            if (search.value) return; // somebody already typed or picked another
            this.pickedPatient.set({ ...row, label: row.name } as PatientLookupRow);
            search.setValue({ _id: row._id, label: row.name });
          },
          // A patient that cannot be read is not chosen behind the empty field.
          error: () => {
            if (!search.value) patient.setValue(null);
          },
        });
    }
  }

  /** "Same person — use this": the registered patient instead of a new one. */
  protected usePatient(row: PatientLookupRow): void {
    this.pickedPatient.set(row);
    this.form.get('patientSearch')!.setValue({ _id: row._id, label: row.label || row.name || '' });
    this.duplicates.set([]);
  }

  /**
   * Switch between picking a registered patient and registering one inline.
   * Validators move with the mode: whichever input is hidden must not be able
   * to block the save. Driven by the patient field (`followPatientField`).
   */
  protected setPatientMode(mode: 'existing' | 'new'): void {
    this.patientMode.set(mode);
    this.form.get('patientMode')?.setValue(mode);

    const existing = this.form.get('patient');
    const inline = this.form.get('newPatient');

    if (mode === 'new') {
      existing?.clearValidators();
      existing?.setValue(null);
      inline?.get('name')?.setValidators(Validators.required);
      inline?.get('gender')?.setValidators(Validators.required);
      inline?.get('dateOfBirth')?.setValidators(Validators.required);
    } else {
      existing?.setValidators(Validators.required);
      inline?.get('name')?.clearValidators();
      inline?.get('gender')?.clearValidators();
      inline?.get('dateOfBirth')?.clearValidators();
      inline?.reset({ name: '', gender: '', dateOfBirth: '', phone: '', nationalId: '' });
    }

    existing?.updateValueAndValidity();
    inline?.get('name')?.updateValueAndValidity();
    inline?.get('gender')?.updateValueAndValidity();
    inline?.get('dateOfBirth')?.updateValueAndValidity();
  }

  /** More tests on the visit being edited — priced, and its invoice re-priced, server-side. */
  protected addTests(): void {
    const visit = this.visit();
    if (!visit) return;
    const data: AddTestsModalData = {
      visitId: visit._id,
      visitCode: visit.code,
      existingTestIds: this.items().map((item) => item.test._id),
    };
    this.modals
      .open(AddTestsModal, { data }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((added) => {
        if (added) this.reloadItems(visit._id);
      });
  }

  /**
   * Takes a test nothing has been done with off the visit — the invoice is
   * re-priced server-side. A refusal (a sample taken meanwhile, more paid than
   * the visit would then cost) stays in the dialog.
   */
  protected removeTest(item: VisitItem): void {
    const visit = this.visit();
    if (!visit) return;
    void this.confirm
      .ask({
        titleKey: 'lis.visits.removeTest.title',
        messageKey: 'lis.visits.removeTest.message',
        color: 'error',
        action: () => this.api.removeTest(visit._id, item._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.visits.removeTest.done'),
          type: 'success',
        });
        this.reloadItems(visit._id);
      });
  }

  private reloadItems(visitId: ObjectId): void {
    this.api
      .items(visitId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((items) => {
        this.items.set(items ?? []);
        // Re-priced server-side by the same call: the panel must not keep the
        // total from before the test was added.
        this.loadInvoice(visitId);
      });
  }
}

/** The inline-patient block, with the optionals dropped when left blank. */
function toInlinePatient(v: VisitFormValue): InlinePatient {
  const p = v.newPatient;
  return {
    name: p.name,
    gender: p.gender as InlinePatient['gender'],
    dateOfBirth: p.dateOfBirth,
    ...(p.phone ? { phone: p.phone } : {}),
    ...(p.nationalId ? { nationalId: p.nationalId } : {}),
  };
}
