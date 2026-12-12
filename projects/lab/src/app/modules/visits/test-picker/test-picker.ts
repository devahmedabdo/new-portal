import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Badge, Btn, Icon, LatinKeysDirective, Loading } from '@space/ui';
import { EMPTY, Subject, catchError, startWith, switchMap, tap } from 'rxjs';

import { SampleType } from '../../../core/models/lis.enums';
import { ObjectId } from '../../../core/models/lis.models';
import { TestCategoriesApi, TestGroupsApi } from '../../test-catalog/data-access/test-catalog.api';
import { TestCategoryRow, TestGroupRow } from '../../test-catalog/data-access/test-catalog.models';
import { PickerCatalogue, PickerTest } from './picker-catalogue';
import { indexTests, searchTests } from './picker-search';

/**
 * The height of one row of the list, in px. Fixed, because the list is
 * virtual: the viewport places rows by this number, and a row drawn any
 * other height drifts away from the scrollbar.
 */
const ROW_HEIGHT = 52;

/**
 * Picking the tests for a visit — a searchable catalogue beside the basket of
 * what is picked, in place of a multi-select dropdown that hid both.
 *
 * - **Find:** type a name or code, or narrow by category. The whole active
 *   catalogue is held here (`PickerCatalogue`, kept between pickers), so the
 *   list follows every keystroke without asking the server; it is virtual, so
 *   a thousand tests draw as the dozen on screen. The box types English on an
 *   Arabic keyboard too (`saLatinKeys`): reception has usually just typed the
 *   patient's name in Arabic, and every test is named and coded in Latin.
 * - **Pick:** click a test, or move with ↑/↓ and press Enter. A pick clears the
 *   search, ready for the next test. Backspace in an empty search takes the
 *   last test back out.
 * - **Review:** the basket lists what is picked, each removable, and counts the
 *   samples they need — "Blood · 3, Urine · 1" — which is what reception has to
 *   collect.
 *
 * Tests already on the visit (`exclude`) are shown ticked and cannot be picked
 * again; the server would refuse them anyway.
 *
 * **Not drawn now** (`later`): where the laboratory collects a visit's samples
 * on save (`hideCollect`), each picked test can be held for later — a lipid
 * profile for a patient who has eaten. Held tests leave the sample counts, and
 * the save collects everything else (`collectLater`). Given no `later`
 * control, nothing of it shows.
 *
 * It writes the form's `tests` control directly and shows that control's errors
 * — a server refusal included — under itself. No prices: the visit's invoice is
 * priced server-side, from the price list and the insurance contract.
 */
@Component({
  selector: 'app-test-picker',
  templateUrl: './test-picker.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ScrollingModule, TranslocoDirective, LocalizedPipe, Icon, Btn, Badge, Loading, LatinKeysDirective],
})
export class TestPicker {
  /** The form's `tests` control — test ids. */
  readonly control = input.required<AbstractControl<ObjectId[] | null>>();
  /** Tests already on the visit: shown, never offered again. */
  readonly exclude = input<readonly ObjectId[]>([]);
  /**
   * The form's `collectLater` control — the picked tests whose sample is not
   * drawn now. Given only where the laboratory collects on save; kept within
   * what is picked.
   */
  readonly later = input<AbstractControl<ObjectId[] | null> | null>(null);

  private readonly source = inject(PickerCatalogue);
  private readonly categoriesApi = inject(TestCategoriesApi);
  private readonly groupsApi = inject(TestGroupsApi);

  protected readonly rowHeight = ROW_HEIGHT;
  protected readonly search = signal('');
  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');
  private readonly viewport = viewChild(CdkVirtualScrollViewport);
  protected readonly category = signal<ObjectId | null>(null);
  protected readonly categories = signal<TestCategoryRow[]>([]);
  /** The laboratory's own bundles, offered as chips: one click adds everything in one. */
  protected readonly groups = signal<TestGroupRow[]>([]);
  /** Every active test of the laboratory. */
  protected readonly catalogue = signal<PickerTest[]>([]);
  private readonly indexed = computed(() => indexTests(this.catalogue()));
  /** What the list shows: the category's tests, matched against the search. */
  protected readonly results = computed(() => {
    const category = this.category();
    const tests = category
      ? this.indexed().filter((entry) => entry.test.category === category)
      : this.indexed();
    return searchTests(tests, this.search());
  });
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  /** The row ↑/↓ and Enter act on — the first again whenever the list changes. */
  protected readonly active = linkedSignal({ source: this.results, computation: () => 0 });

  protected readonly selectedIds = signal<ObjectId[]>([]);
  /** The picked tests held for later — the `later` control's value. */
  protected readonly laterIds = signal<ObjectId[]>([]);
  /** Every test seen, so a picked one keeps its name — one a group brought in included. */
  private readonly known = signal(new Map<ObjectId, PickerTest>());
  /** Bumped by every change of the control's state, which is not a signal itself. */
  private readonly controlState = signal(0);

  protected readonly excluded = computed(() => new Set(this.exclude()));
  protected readonly selected = computed<PickerTest[]>(() =>
    this.selectedIds().map(
      (id) => this.known().get(id) ?? { _id: id, name: '…', code: '', sampleType: 'other' },
    ),
  );
  /** How many picked tests are held for later — shown beside the sample counts. */
  protected readonly heldCount = computed(() => {
    const picked = new Set(this.selectedIds());
    return this.later() ? this.laterIds().filter((id) => picked.has(id)).length : 0;
  });
  /** What the picked tests need collected NOW, by sample type, largest first. */
  protected readonly samples = computed(() => {
    const counts = new Map<SampleType, number>();
    const held = this.later() ? new Set(this.laterIds()) : new Set<ObjectId>();
    for (const test of this.selected()) {
      if (held.has(test._id)) continue;
      counts.set(test.sampleType, (counts.get(test.sampleType) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count);
  });
  protected readonly errorShown = computed(() => {
    this.controlState();
    const control = this.control();
    return control.touched && control.invalid;
  });
  /** The server's refusal of the tests, when it gave one — shown in its own words. */
  protected readonly serverError = computed(() => {
    this.controlState();
    const server = this.control().errors?.['server'];
    return typeof server === 'string' ? server : null;
  });

  private readonly retry$ = new Subject<void>();

  constructor() {
    this.categoriesApi
      .list({ limit: 100 })
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (page) => this.categories.set(page.items ?? []),
        error: () => this.categories.set([]),
      });

    // The laboratory's own bundles. Losing them costs the chips and nothing
    // else — the catalogue underneath is what a visit actually needs.
    this.groupsApi
      .list({ limit: 100, columns: { status: 'active' } })
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (page) => this.groups.set(page.items ?? []),
        error: () => this.groups.set([]),
      });

    this.retry$
      .pipe(
        startWith(null),
        tap(() => {
          this.loading.set(true);
          this.failed.set(false);
        }),
        switchMap(() =>
          this.source.tests().pipe(
            catchError(() => {
              this.loading.set(false);
              this.failed.set(true);
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((tests) => {
        this.loading.set(false);
        this.catalogue.set(tests);
        this.remember(tests);
      });

    // A new list starts at its top, where its first row — the active one — is.
    effect(() => {
      this.results();
      untracked(() => {
        const viewport = this.viewport();
        if (viewport && viewport.measureScrollOffset() > 0) viewport.scrollToOffset(0);
      });
    });

    // The control is the source of truth: follow its value and its state.
    effect((onCleanup) => {
      const control = this.control();
      const subscription = control.events
        .pipe(startWith(null))
        .subscribe(() => {
          this.selectedIds.set([...(control.value ?? [])]);
          this.controlState.update((n) => n + 1);
        });
      onCleanup(() => subscription.unsubscribe());
    });

    // And the held ones, the same way, when there is a control for them.
    effect((onCleanup) => {
      const later = this.later();
      if (!later) {
        this.laterIds.set([]);
        return;
      }
      const subscription = later.valueChanges
        .pipe(startWith(later.value))
        .subscribe((ids) => this.laterIds.set([...(ids ?? [])]));
      onCleanup(() => subscription.unsubscribe());
    });
  }

  protected readonly trackTest = (_: number, test: PickerTest): ObjectId => test._id;

  protected isSelected(id: ObjectId): boolean {
    return this.selectedIds().includes(id);
  }

  protected typed(value: string): void {
    this.search.set(value ?? '');
  }

  protected pickCategory(id: ObjectId | null): void {
    this.category.set(id);
  }

  /**
   * Everything in a group, in one click: its tests join what is already picked,
   * minus any the visit already has and any already in the basket. Pressing the
   * same group twice adds nothing the second time.
   *
   * Their names are remembered here too: a group may hold a test that has
   * since been switched off, which the catalogue no longer carries.
   */
  protected addGroup(group: TestGroupRow): void {
    const ids = this.selectedIds();
    const adding = (group.tests ?? []).filter(
      (test) => !this.excluded().has(test._id) && !ids.includes(test._id),
    );
    if (!adding.length) return;

    this.remember(
      adding.map((test) => ({
        _id: test._id,
        name: test.name,
        code: test.code,
        sampleType: test.sampleType,
        turnaroundTime: test.turnaroundTime,
      })),
    );
    this.write([...ids, ...adding.map((test) => test._id)]);
  }

  /** Nothing left to add: every test in it is picked already, or on the visit. */
  protected groupAdded(group: TestGroupRow): boolean {
    const tests = group.tests ?? [];
    if (!tests.length) return true;
    const ids = this.selectedIds();
    return tests.every((test) => ids.includes(test._id) || this.excluded().has(test._id));
  }

  protected retry(): void {
    this.retry$.next();
  }

  protected toggle(test: PickerTest): void {
    if (this.excluded().has(test._id)) return;
    const ids = this.selectedIds();
    const picking = !ids.includes(test._id);
    this.write(picking ? [...ids, test._id] : ids.filter((id) => id !== test._id));
    if (picking) this.readyForNext();
  }

  /**
   * A pick ends that search: the box empties and the whole catalogue comes
   * back, and the focus returns to the box so the next test can be typed
   * straight away — reception enters a visit's tests one after another.
   * Unpicking leaves the search as it was: that is correcting this list.
   */
  private readyForNext(): void {
    this.searchBox()?.nativeElement.focus();
    this.search.set('');
  }

  protected remove(id: ObjectId): void {
    this.write(this.selectedIds().filter((picked) => picked !== id));
  }

  protected isLater(id: ObjectId): boolean {
    return this.laterIds().includes(id);
  }

  /** Hold a picked test for later, or take it back into what is drawn now. */
  protected toggleLater(id: ObjectId): void {
    const later = this.later();
    if (!later) return;
    const ids = this.laterIds();
    later.setValue(ids.includes(id) ? ids.filter((held) => held !== id) : [...ids, id]);
    later.markAsDirty();
  }

  protected clear(): void {
    this.write([]);
  }

  /** ↑/↓ move, Enter picks or unpicks, Backspace in an empty search takes the last one out. */
  protected onKey(event: KeyboardEvent): void {
    const rows = this.results();
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.moveTo(Math.min(this.active() + 1, Math.max(rows.length - 1, 0)));
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.moveTo(Math.max(this.active() - 1, 0));
        break;
      case 'Enter': {
        // Inside a form, Enter would otherwise submit it.
        event.preventDefault();
        const row = rows[this.active()];
        if (row) this.toggle(row);
        break;
      }
      case 'Backspace': {
        const ids = this.selectedIds();
        if (!this.search() && ids.length) this.remove(ids[ids.length - 1]);
        break;
      }
    }
  }

  /**
   * Makes a row the active one and scrolls just enough to show it. The list
   * is virtual, so a row off screen is not merely hidden — it is not drawn,
   * and the keyboard would otherwise be acting on a row nobody can see.
   */
  private moveTo(index: number): void {
    this.active.set(index);
    const viewport = this.viewport();
    const height = viewport?.getViewportSize() ?? 0;
    if (!viewport || !height) return;

    const top = index * ROW_HEIGHT;
    const offset = viewport.measureScrollOffset();
    if (top < offset) viewport.scrollToOffset(top);
    else if (top + ROW_HEIGHT > offset + height) viewport.scrollToOffset(top + ROW_HEIGHT - height);
  }

  private remember(tests: readonly PickerTest[]): void {
    this.known.update((known) => {
      const next = new Map(known);
      for (const test of tests) next.set(test._id, test);
      return next;
    });
  }

  private write(ids: ObjectId[]): void {
    const control = this.control();
    control.setValue(ids);
    control.markAsDirty();
    control.markAsTouched();
    // A test taken out is no longer held: the server refuses a held test not among `tests`.
    const later = this.later();
    const held = this.laterIds();
    if (later && held.some((id) => !ids.includes(id))) later.setValue(held.filter((id) => ids.includes(id)));
  }
}
