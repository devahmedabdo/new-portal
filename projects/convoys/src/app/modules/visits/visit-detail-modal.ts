import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ConfirmService, ModalShell } from '@space/ui-modal';
import { Badge, Btn, Icon, SaControl, Selection, TooltipDirective } from '@space/ui';
import { Observable, of, tap } from 'rxjs';

import { ConvoysStore } from '../../core/data/convoys.store';
import { LabTest, Visit } from '../../core/data/models';
import { toNumber, visitTotals } from '../../core/data/money';
import { TestsStore } from '../../core/data/tests.store';
import { SoundService } from '../../core/feedback/sound.service';
import { VisitsStore, toVisitTest } from '../../core/data/visits.store';
import { PrintingService } from '../../core/print/printing.service';
import { MoneyPipe } from '../../shared/money.pipe';
import { StatusBadge } from '../../shared/status-badge';
import { Toaster } from '../../shared/toaster';

export interface VisitModalData {
  id: string;
}

/**
 * One visit, in full (`/visits` → row).
 *
 * Two kinds of editing live here, and the split is deliberate:
 *
 * - The patient's details and the discount are a FORM. They are corrections to
 *   what was typed, they only make sense together, and they are saved as one
 *   with the shared save bar and its change stack behind them.
 * - Tests, payments and delivery are EVENTS. Each one happens at a moment and
 *   is recorded then — a payment taken at the desk must not sit unsaved in a
 *   modal waiting for someone to press a button, which is exactly how the old
 *   screen lost them.
 */
@Component({
  selector: 'app-visit-detail-modal',
  templateUrl: './visit-detail-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    DatePipe,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Selection,
    Btn,
    Badge,
    Icon,
    TooltipDirective,
    MoneyPipe,
    StatusBadge,
  ],
  providers: [
    provideFormStore<Visit | null, Visit>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          name: fb.control('', Validators.required),
          age: fb.control(''),
          gender: fb.control<'male' | 'female' | null>(null),
          phone: fb.control(''),
          doctor: fb.control(''),
          notes: fb.control(''),
          discount: fb.control(0, Validators.min(0)),
        });
      },
      load: () => of(inject(VisitsStore).byId(inject<VisitModalData>(DIALOG_DATA).id) ?? null),
      toForm: (visit) => ({
        name: visit?.name ?? '',
        age: visit?.age ?? '',
        gender: visit?.gender ?? null,
        phone: visit?.phone ?? '',
        doctor: visit?.doctor ?? '',
        notes: visit?.notes ?? '',
        discount: visit?.discount ?? 0,
      }),
      submit: (value): Observable<Visit> => {
        const form = value as {
          name: string;
          age: string;
          gender: 'male' | 'female' | null;
          phone: string;
          doctor: string;
          notes: string;
          discount: number;
        };
        const { id } = inject<VisitModalData>(DIALOG_DATA);
        const saved = inject(VisitsStore).update(id, {
          ...form,
          discount: toNumber(form.discount),
        });
        return of(saved!);
      },
      successToastKey: 'cv.visits.saved',
      embedded: true,
    }),
  ],
})
export class VisitDetailModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<Visit | null, Visit>;
  protected readonly form = this.store.form;

  private readonly id = inject<VisitModalData>(DIALOG_DATA).id;
  private readonly visits = inject(VisitsStore);
  private readonly tests = inject(TestsStore);
  private readonly convoys = inject(ConvoysStore);
  private readonly sound = inject(SoundService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(Toaster);
  private readonly printing = inject(PrintingService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /** The live row: every immediate action re-reads through this. */
  protected readonly visit = computed<Visit | null>(
    () => this.visits.all().find((row) => row.id === this.id) ?? null,
  );

  protected readonly convoy = computed(() =>
    this.visit() ? this.convoys.byId(this.visit()!.convoyId) : undefined,
  );

  /** Totals reflect the STAGED discount, so the effect of typing one is visible. */
  private readonly formValue = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue() as Record<string, unknown>,
  });

  protected readonly totals = computed(() => {
    const visit = this.visit();
    if (!visit) return visitTotals({ tests: [], discount: 0, payments: [] });
    return visitTotals({
      ...visit,
      discount: toNumber((this.formValue() as { discount?: unknown }).discount ?? visit.discount),
    });
  });

  // ----- the test picker, shown on demand ----------------------------------

  protected readonly picking = signal(false);
  protected readonly search = new FormControl('', { nonNullable: true });
  private readonly term = toSignal(this.search.valueChanges, { initialValue: '' });

  protected readonly results = computed<LabTest[]>(() => {
    const term = this.term().trim().toLowerCase();
    const taken = new Set((this.visit()?.tests ?? []).map((test) => test.code.toLowerCase()));
    return this.tests
      .active()
      .filter((test) => !taken.has(test.code.toLowerCase()))
      .filter(
        (test) =>
          !term ||
          test.code.toLowerCase().startsWith(term) ||
          test.name.toLowerCase().includes(term),
      )
      .slice(0, 25);
  });

  // ----- the payment being taken -------------------------------------------

  protected readonly paymentAmount = new FormControl<number | null>(null);
  protected readonly paymentNote = new FormControl('', { nonNullable: true });

  constructor() {
    // Deleted elsewhere — another tab, or this modal's own delete — leaves
    // nothing to edit, so the modal closes rather than showing an empty shell.
    toObservable(this.visit)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((visit) => {
        if (!visit) this.dialogRef.close();
      });
  }

  // ----- immediate actions -------------------------------------------------

  protected addTest(test: LabTest): void {
    const visit = this.visit();
    if (!visit) return;
    this.visits.setTests(visit.id, [...visit.tests, toVisitTest(test)]);
    this.sound.add();
    this.search.setValue('');
  }

  protected removeTest(index: number): void {
    const visit = this.visit();
    if (!visit) return;
    this.visits.setTests(
      visit.id,
      visit.tests.filter((_, position) => position !== index),
    );
    this.sound.remove();
    this.toaster.success('cv.visits.tests.removed');
  }

  protected addPayment(): void {
    const visit = this.visit();
    const amount = toNumber(this.paymentAmount.value);
    if (!visit || amount <= 0) return;

    this.visits.addPayment(visit.id, amount, this.paymentNote.value);
    this.paymentAmount.reset(null);
    this.paymentNote.setValue('');
    this.toaster.success('cv.visits.settled');
  }

  protected settle(): void {
    const visit = this.visit();
    if (!visit) return;
    this.visits.settle(visit.id);
    this.toaster.success('cv.visits.settled');
  }

  protected removePayment(paymentId: string): void {
    const visit = this.visit();
    if (!visit) return;
    this.visits.removePayment(visit.id, paymentId);
  }

  protected toggleDelivered(): void {
    const visit = this.visit();
    if (!visit) return;
    this.visits.setDelivered(visit.id, !visit.delivered);
  }

  protected print(): void {
    const visit = this.visit();
    if (visit) this.printing.printReceipt(visit);
  }

  protected remove(): void {
    const visit = this.visit();
    if (!visit) return;

    void this.confirm
      .ask({
        titleKey: 'cv.visits.deleteTitle',
        messageKey: 'cv.visits.deleteMessage',
        color: 'error',
        action: () => of(null).pipe(tap(() => this.visits.remove(visit.id))),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.deleted('cv.visits.deleted');
        this.dialogRef.close();
      });
  }

  /** The current list price, when it has moved since this visit was charged. */
  protected listPrice(code: string, charged: number): number | null {
    const current = this.tests.byCode(code);
    return current && current.price !== charged ? current.price : null;
  }
}
