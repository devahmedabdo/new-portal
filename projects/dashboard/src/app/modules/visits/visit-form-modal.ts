import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Datepicker, Icon, Option, SaControl, Select, Selection } from '@space-ui/ui';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import {
  CYCLE_PHASES,
  GENDERS,
  MENOPAUSAL_STATUSES,
  VISIT_PRIORITIES,
} from '../../core/models/lis.enums';
import { LocalizedText, ObjectId } from '../../core/models/lis.models';
import { VisitsApi } from './data-access/visits.api';
import { InlinePatient, VisitPayload, VisitRow } from './data-access/visits.models';

interface VisitModalData {
  value: string;
  /** Pre-selects the patient when opened from a patient's screen. */
  patientId?: ObjectId;
}

interface VisitFormValue {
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
  priority: string;
  priceList: ObjectId | null;
  insuranceCompany: ObjectId | null;
  branch: ObjectId | null;
  referringDoctor: LocalizedText;
  notes: string | null;

  pregnant: boolean;
  pregnancyWeeks: number | null;
  menopausalStatus: string;
  cyclePhase: string;

  fasting: boolean;
  onBloodThinners: boolean;
  homeCollection: boolean;
}

/**
 * New visit (API guide section 5.5) — the main transaction.
 *
 * Creating it generates the visit code, creates one visit item per selected test
 * at the current price list rate, and issues an invoice with insurance coverage
 * already applied. There is no edit endpoint: a visit is only ever created, so
 * this modal has no `load`.
 *
 * Two things this form owns beyond the order itself:
 *
 *  - a patient can be REGISTERED INLINE. Patient, visit, items and invoice all
 *    commit together, so a rejected visit never leaves a half-registered patient.
 *  - the SAMPLE CONTEXT (pregnancy, cycle phase, menopausal status) decides which
 *    reference interval every result on this visit is judged against (section 13).
 *    It is captured here because it describes the patient at sampling time, and
 *    entering results later still uses what was recorded now.
 *
 * Prices are deliberately not previewed: the invoice is priced server-side from
 * the price list and the insurance contract, so the cashier screen is the only
 * place that shows money for this visit.
 */
@Component({
  selector: 'app-visit-form-modal',
  templateUrl: './visit-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Selection,
    Datepicker,
    Icon,
  ],
  providers: [
    provideFormStore<null, VisitRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const data = inject<VisitModalData>(DIALOG_DATA);
        return fb.group({
          patientMode: fb.control<'existing' | 'new'>('existing'),
          // Required-ness is swapped with the mode by the component, since only
          // one of the two patient inputs is live at a time.
          patient: fb.control<ObjectId | null>(data.patientId ?? null, Validators.required),
          newPatient: fb.group({
            // One field: a patient's name is a proper noun, not a translation pair.
            name: fb.control(''),
            gender: fb.control(''),
            dateOfBirth: fb.control(''),
            phone: fb.control(''),
            nationalId: fb.control(''),
          }),

          // At least one test — the backend rejects an empty list.
          tests: fb.control<ObjectId[]>([], [Validators.required, Validators.minLength(1)]),
          priority: fb.control<string>('normal', Validators.required),
          priceList: fb.control<ObjectId | null>(null),
          insuranceCompany: fb.control<ObjectId | null>(null),
          branch: fb.control<ObjectId | null>(null),
          referringDoctor: fb.group({
            ar: fb.control(''),
            en: fb.control(''),
          }),
          notes: fb.control<string | null>(null),

          // ----- sample context: decides the reference interval -------------
          pregnant: fb.control(false),
          pregnancyWeeks: fb.control<number | null>(null, [
            Validators.min(0),
            Validators.max(45),
          ]),
          menopausalStatus: fb.control(''),
          cyclePhase: fb.control(''),

          // ----- clinical context: recorded, not used for flagging ----------
          fasting: fb.control(false),
          onBloodThinners: fb.control(false),
          homeCollection: fb.control(false),
        });
      },
      submit: (value) => {
        const v = value as unknown as VisitFormValue;
        const doctor = v.referringDoctor;

        const body: VisitPayload = {
          patient: v.patientMode === 'new' ? toInlinePatient(v) : (v.patient as ObjectId),
          tests: v.tests,
          priority: v.priority as VisitPayload['priority'],
          priceList: v.priceList || null,
          insuranceCompany: v.insuranceCompany || null,
          branch: v.branch || null,
          // Both languages blank means the field was skipped — send null rather
          // than an empty bilingual object.
          referringDoctor: doctor.ar || doctor.en ? doctor : null,
          notes: v.notes || null,

          // Flags are computed from these, so send only what was actually
          // recorded: a blank select must not become a condition.
          pregnant: v.pregnant,
          ...(v.pregnant && v.pregnancyWeeks !== null
            ? { pregnancyWeeks: v.pregnancyWeeks }
            : {}),
          ...(v.menopausalStatus
            ? { menopausalStatus: v.menopausalStatus as VisitPayload['menopausalStatus'] }
            : {}),
          ...(v.cyclePhase ? { cyclePhase: v.cyclePhase as VisitPayload['cyclePhase'] } : {}),

          fasting: v.fasting,
          onBloodThinners: v.onBloodThinners,
          homeCollection: v.homeCollection,
        };

        return inject(VisitsApi).create(body);
      },
      successToastKey: 'lis.visits.created',
      embedded: true,
    }),
  ],
})
export class VisitFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, VisitRow>;
  protected readonly form = this.store.form;

  protected readonly priorities = VISIT_PRIORITIES;
  protected readonly genders = GENDERS;
  protected readonly menopausalStatuses = MENOPAUSAL_STATUSES;
  protected readonly cyclePhases = CYCLE_PHASES;

  private readonly dialogRef = inject(DialogRef);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** How many tests are on the visit — the only live feedback the order needs. */
  private readonly selectedTests = signal<ObjectId[]>([]);
  protected readonly testCount = computed(() => this.selectedTests().length);

  protected readonly patientMode = signal<'existing' | 'new'>('existing');
  protected readonly registeringPatient = computed(() => this.patientMode() === 'new');

  /** Pregnancy weeks only mean something while `pregnant` is on. */
  protected readonly pregnant = signal(false);

  constructor() {
    this.form
      .get('tests')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((ids: ObjectId[] | null) => this.selectedTests.set(ids ?? []));

    this.form
      .get('pregnant')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value: boolean | null) => {
        this.pregnant.set(!!value);
        // Clear the weeks when pregnancy is switched off, so a stale number
        // cannot ride along and put the visit in a trimester.
        if (!value) this.form.get('pregnancyWeeks')?.setValue(null);
      });

    // A created visit goes straight to its detail screen — the next step is
    // always collecting samples for the items it just generated.
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((visit) => {
      this.dialogRef.close();
      if (visit?._id) void this.router.navigate(['/visits', visit._id]);
    });
  }

  /**
   * Switch between picking a registered patient and registering one inline.
   * Validators move with the mode: whichever input is hidden must not be able
   * to block the save.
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
