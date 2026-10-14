import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Badge, Btn, BtnsGroup, Card, Icon, PageHeadActions, SaControl, Selection, TooltipDirective } from '@space/ui';

import { ConvoysStore } from '../../core/data/convoys.store';
import { LabTest, VisitTest } from '../../core/data/models';
import { toNumber, visitTotals } from '../../core/data/money';
import { TestsStore } from '../../core/data/tests.store';
import { VisitsStore, toVisitTest } from '../../core/data/visits.store';
import { SoundService } from '../../core/feedback/sound.service';
import { PrintingService } from '../../core/print/printing.service';
import { MoneyPipe } from '../../shared/money.pipe';
import { Toaster } from '../../shared/toaster';

/** How many catalogue rows the picker shows before asking for a narrower term. */
const RESULT_LIMIT = 40;

/**
 * Registration (`/register`) — the screen the app exists for.
 *
 * Three deliberate changes from the old `system` screen:
 *
 * - ONE search box instead of separate "code" and "name" fields. They were
 *   mutually exclusive (typing in either cleared the other), and a single box
 *   that matches both is what the two fields were emulating between them.
 * - The catalogue is FILTERED rather than hidden. The old table rendered all
 *   384 rows and set `[hidden]` on the ones that did not match, so every
 *   keystroke re-evaluated a string match against every row in the DOM.
 * - Nothing is saved until the visit is. The old flow wrote the patient on
 *   submit but computed the total by mutating a component field as tests were
 *   added, so a half-finished registration could bank a total with no patient.
 *
 * Prices are snapshotted into the visit on add (`toVisitTest`), which is what
 * makes the price list safely editable afterwards.
 */
@Component({
  selector: 'app-register-page',
  templateUrl: './register-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    RouterLink,
    Card,
    Btn,
    Icon,
    Badge,
    Alert,
    SaControl,
    Selection,
    TooltipDirective,
    MoneyPipe,
    BtnsGroup,
    PageHeadActions,
  ],
})
export class RegisterPage {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly tests = inject(TestsStore);
  private readonly visits = inject(VisitsStore);
  private readonly convoys = inject(ConvoysStore);
  private readonly printing = inject(PrintingService);
  private readonly sound = inject(SoundService);
  private readonly toaster = inject(Toaster);
  private readonly router = inject(Router);

  private readonly searchBox = viewChild('searchBox', { read: ElementRef<HTMLElement> });

  protected readonly convoy = this.convoys.active;
  protected readonly catalogueSize = computed(() => this.tests.active().length);

  protected readonly form = this.fb.group({
    name: this.fb.control('', Validators.required),
    age: this.fb.control(''),
    gender: this.fb.control<'male' | 'female' | null>('male'),
    phone: this.fb.control(''),
    doctor: this.fb.control(''),
    notes: this.fb.control(''),
    discount: this.fb.control(0, Validators.min(0)),
    paid: this.fb.control(0, Validators.min(0)),
  });

  /** The search box is not part of the payload, so it stands on its own. */
  protected readonly search = new FormControl('', { nonNullable: true });

  private readonly term = toSignal(this.search.valueChanges, { initialValue: '' });
  private readonly values = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });

  /** The basket: snapshots, in the order they were added. */
  protected readonly basket = signal<VisitTest[]>([]);

  protected readonly totals = computed(() =>
    visitTotals({
      tests: this.basket(),
      discount: toNumber(this.values().discount),
      // The amount typed into "paid" is treated as one payment up front, which
      // is what it becomes on save.
      payments: [{ id: 'draft', amount: toNumber(this.values().paid), at: '', note: '' }],
    }),
  );

  /** Codes already in the basket — the catalogue marks them rather than hiding. */
  private readonly takenCodes = computed(
    () => new Set(this.basket().map((test) => test.code.toLowerCase())),
  );

  /**
   * Catalogue matches for the current term, best first: an exact code, then
   * codes that start with it, then names that contain it.
   */
  protected readonly results = computed<LabTest[]>(() => {
    const term = this.term().trim().toLowerCase();
    const tests = this.tests.active();
    if (!term) return [...tests].sort((a, b) => a.name.localeCompare(b.name)).slice(0, RESULT_LIMIT);

    const scored = tests
      .map((test) => ({ test, rank: this.rank(test, term) }))
      .filter((row) => row.rank > 0)
      .sort((a, b) => b.rank - a.rank || a.test.name.localeCompare(b.test.name));

    return scored.slice(0, RESULT_LIMIT).map((row) => row.test);
  });

  protected readonly resultsTruncated = computed(() => this.results().length === RESULT_LIMIT);

  /** Same name, same convoy — worth a word, never a block. */
  protected readonly duplicateName = computed(() => {
    const convoyId = this.convoys.activeIdValue();
    const name = this.values().name ?? '';
    return !!convoyId && this.visits.nameTaken(name, convoyId);
  });

  protected readonly canSave = computed(() => {
    // `form.valid` is not a signal, so the form's own value stream is what
    // makes this recompute — without it, typing the patient's name would not
    // re-enable the button until something else on the page changed.
    this.values();
    return this.basket().length > 0 && !this.convoy()?.closed && this.form.valid;
  });

  protected isInBasket(test: LabTest): boolean {
    return this.takenCodes().has(test.code.toLowerCase());
  }

  protected add(test: LabTest): void {
    if (this.isInBasket(test)) return;
    this.basket.update((rows) => [...rows, toVisitTest(test)]);
    this.sound.add();
    this.search.setValue('');
    this.focusSearch();
  }

  protected removeAt(index: number): void {
    this.basket.update((rows) => rows.filter((_, position) => position !== index));
    this.sound.remove();
  }

  protected clearBasket(): void {
    this.basket.set([]);
  }

  /**
   * Enter adds the best match and clears the box, so a run of codes can be
   * typed without ever leaving the keyboard — the way the old screen worked,
   * and the reason the desk could keep up with a queue.
   */
  protected onEnter(): void {
    const match = this.results().find((test) => !this.isInBasket(test));
    if (match) this.add(match);
  }

  protected save(print = false): void {
    const convoy = this.convoy();
    if (!convoy || !this.canSave()) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    const visit = this.visits.create({
      convoyId: convoy.id,
      payload: {
        name: value.name,
        age: value.age,
        gender: value.gender,
        phone: value.phone,
        doctor: value.doctor,
        notes: value.notes,
        discount: toNumber(value.discount),
      },
      tests: this.basket(),
      paid: toNumber(value.paid),
    });

    this.toaster.success('cv.register.saved', { code: visit.code });
    if (print) this.printing.printReceipt(visit);

    this.reset();
  }

  protected goToPriceList(): void {
    void this.router.navigate(['/price-list']);
  }

  private reset(): void {
    this.form.reset({
      name: '',
      age: '',
      gender: null,
      phone: '',
      doctor: '',
      notes: '',
      discount: 0,
      paid: 0,
    });
    this.basket.set([]);
    this.search.setValue('');
    // Straight back to the first field: the next patient is already waiting.
    this.focusName();
  }

  private rank(test: LabTest, term: string): number {
    const code = test.code.toLowerCase();
    const name = test.name.toLowerCase();
    if (code === term) return 100;
    if (code.startsWith(term)) return 60;
    if (name.startsWith(term)) return 40;
    if (name.includes(term)) return 20;
    return 0;
  }

  private focusSearch(): void {
    this.searchBox()?.nativeElement.querySelector('input')?.focus();
  }

  private focusName(): void {
    const input = document.querySelector<HTMLInputElement>('[data-field="patient-name"] input');
    input?.focus();
  }
}
