import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of, switchMap } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { UnitsApi } from '../data-access/inventory.api';
import { UnitPayload, UnitRow, UomDimension } from '../data-access/inventory.models';

interface UnitModalData {
  value: string;
}

interface UnitFormValue {
  id: ObjectId | null;
  code: string;
  name: LocalizedText;
  symbol: string;
  dimension: UomDimension;
  isBase: boolean;
  factorToBase: number;
  precision: number;
  isActive: boolean;
}

/**
 * Create or edit a unit of measure.
 *
 * `isBase` is DERIVED here, not chosen. The server allows exactly one base per
 * dimension, refuses a second, and refuses demoting the only one — which leaves
 * precisely one legal value for any given dimension:
 *
 *  - the dimension has no base yet  -> this unit becomes it (forced on)
 *  - the dimension has another base -> this unit cannot be one (forced off)
 *  - this unit IS the base          -> it stays the base
 *
 * Rendering that as a toggle would offer three choices where the server accepts
 * one, so it is shown as an explained state instead. The lookup that decides it
 * runs on every `dimension` change.
 *
 * `factorToBase` is how many base units this one is worth, so it is meaningless
 * on the base itself — the server forces it to 1 there regardless of what is
 * sent, and the field is hidden to match.
 *
 * Changing `dimension` on a unit any item already references is refused (a
 * stored `500` recorded as kilograms would silently become 500 metres). That
 * cannot be predicted from here, so the 422 lands on the field with the hint
 * explaining why.
 */
@Component({
  selector: 'app-unit-form-modal',
  templateUrl: './unit-form-modal.html',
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
    Alert,
    StatusChanger,
  ],
  providers: [
    provideFormStore<UnitRow | null, UnitRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          symbol: fb.control(''),
          dimension: fb.control<UomDimension | null>(null, Validators.required),
          // Derived from the dimension; see the class docblock.
          isBase: fb.control(false),
          factorToBase: fb.control(1, [Validators.required, Validators.min(0.000001)]),
          precision: fb.control(3, [Validators.required, Validators.min(0), Validators.max(6)]),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<UnitModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(UnitsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              symbol: row.symbol ?? '',
              dimension: row.dimension,
              isBase: row.isBase,
              factorToBase: row.factorToBase,
              precision: row.precision,
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' },
              symbol: '',
              dimension: null,
              isBase: false,
              factorToBase: 1,
              precision: 3,
              isActive: true,
            },
      submit: (value) => {
        const v = value as unknown as UnitFormValue;
        const api = inject(UnitsApi);

        const body: UnitPayload = {
          name: v.name,
          symbol: v.symbol?.trim() || undefined,
          dimension: v.dimension,
          isBase: v.isBase,
          // Sent for completeness; the server forces 1 on a base unit anyway.
          factorToBase: v.isBase ? 1 : Number(v.factorToBase),
          precision: Number(v.precision),
          isActive: v.isActive,
        };
        // Omitted rather than blank, so the server generates `UOM-00001`.
        const code = v.code?.trim().toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.units.saved',
      embedded: true,
    }),
  ],
})
export class UnitFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<UnitRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<UnitModalData>(DIALOG_DATA).value === 'new';

  private readonly api = inject(UnitsApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly dimensions = signal<UomDimension[]>([]);

  /**
   * The dimension's existing base, once looked up. `undefined` means "not asked
   * yet" — which is a third state, not a missing base, and the form must not
   * claim anything about `isBase` until it resolves.
   */
  private readonly basePeer = signal<UnitRow | null | undefined>(undefined);
  protected readonly checking = signal(false);

  /**
   * The chosen dimension, mirrored out of the form. A `computed` cannot read
   * the control directly — a FormControl is not a signal, so nothing would
   * recompute when it changes.
   */
  private readonly dimension = signal<UomDimension | null>(null);
  protected readonly hasDimension = computed(() => this.dimension() !== null);

  /** `DIALOG_DATA.value` is either `'new'` or the id, so this needs no signal. */
  private readonly editingId: ObjectId | null = this.isNew
    ? null
    : inject<UnitModalData>(DIALOG_DATA).value;

  /** Which of the three base states applies, for the explanatory note. */
  protected readonly baseState = computed<'unknown' | 'becomes' | 'isBase' | 'blocked'>(() => {
    const peer = this.basePeer();
    if (peer === undefined) return 'unknown';
    if (!peer) return 'becomes';
    return peer._id === this.editingId ? 'isBase' : 'blocked';
  });

  /** The code of the unit already anchoring this dimension, for the note. */
  protected readonly peerCode = computed(() => this.basePeer()?.code ?? '');

  protected readonly isBase = computed(() => {
    const state = this.baseState();
    return state === 'becomes' || state === 'isBase';
  });

  constructor() {
    this.api
      .dimensions()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((dimensions) => this.dimensions.set(dimensions));

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));

    // Every dimension change re-asks who the base is — including the one the
    // store fires when an existing unit finishes loading.
    this.form
      .get('dimension')
      ?.valueChanges.pipe(
        takeUntilDestroyed(this.destroyRef),
        switchMap((dimension: UomDimension | null) => {
          this.dimension.set(dimension ?? null);
          this.basePeer.set(undefined);
          if (!dimension) return of(undefined);
          this.checking.set(true);
          return this.api.baseFor(dimension);
        }),
      )
      .subscribe({
        next: (peer) => {
          this.checking.set(false);
          // `undefined` here means the dimension was cleared, not that the
          // dimension has no base — the two must not collapse into one state.
          this.basePeer.set(peer);
          this.applyBaseState();
        },
        // A failed lookup must not lock the form shut: fall back to letting the
        // server decide, which is what happens without this screen anyway.
        error: () => {
          this.checking.set(false);
          this.basePeer.set(null);
          this.applyBaseState();
        },
      });
  }

  /**
   * Push the derived `isBase` into the form and keep `factorToBase` consistent
   * with it — a base unit is worth 1 of itself, so the control is pinned rather
   * than left showing a number the server will overwrite.
   */
  private applyBaseState(): void {
    const isBase = this.isBase();
    this.form.get('isBase')?.setValue(isBase, { emitEvent: false });

    const factor = this.form.get('factorToBase');
    if (!factor) return;
    if (isBase) {
      factor.setValue(1, { emitEvent: false });
      factor.disable({ emitEvent: false });
    } else if (factor.disabled) {
      factor.enable({ emitEvent: false });
    }
  }
}
