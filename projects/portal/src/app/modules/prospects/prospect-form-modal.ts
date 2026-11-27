import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select, Selection } from '@space/ui';

import { ChoiceChips } from '../../shared/choice-chips/choice-chips';
import { debounceTime, distinctUntilChanged, map, merge, of, startWith, switchMap, catchError } from 'rxjs';

import { ProspectsApi } from './data-access/prospects.api';
import {
  CURRENT_SYSTEMS,
  LOST_REASONS,
  OPEN_STATES,
  PROSPECT_CHANNELS,
  PROSPECT_COUNTRIES,
  PROSPECT_EDITIONS,
  PROSPECT_FRIENDSHIPS,
  PROSPECT_ROLES,
  PROSPECT_STATES,
  ProspectMatch,
  ProspectPayload,
  ProspectRow,
  ProspectState,
} from './data-access/prospects.models';
import { ProspectCarry, ProspectEntryMemory } from './prospect-entry-memory';

/** What the form is loaded from: the row being edited, or the last entry's carry for a new one. */
interface LoadedProspect {
  row: ProspectRow | null;
  carry: ProspectCarry | null;
  profileUrl?: string | null;
}

export interface ProspectModalData {
  /** `'new'` or the id of the one to edit. */
  value: string;
  /** A new one's link, already known — the link just searched for and not found. */
  profileUrl?: string | null;
}

/** A form's text, as the server takes it: blank is "none". */
const text = (value: unknown): string | null => {
  const s = String(value ?? '').trim();
  return s ? s : null;
};

/**
 * Add or edit one prospect — who they are (their Facebook link first: it is
 * what was copied from the group), where they were found and with which
 * message, their laboratory, and where they stand.
 *
 * A NEW one starts from the last one's group, message, country and state, and
 * can reopen itself after the save ("add the next one") — a day's work is a
 * dozen people from one group. While the link or the number is typed the form
 * asks whether that person is saved already; the server refuses the second
 * save anyway (422 on the field), so the warning only spares the trip.
 */
@Component({
  selector: 'app-prospect-form-modal',
  templateUrl: './prospect-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, LocalizedPipe, ModalShell, Form, FormSaveBar, SaControl, Select, Option, Selection, Datepicker, Alert, ChoiceChips],
  providers: [
    provideFormStore<LoadedProspect, ProspectRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<string | null>(null),
          profileUrl: fb.control(''),
          name: fb.control('', [Validators.required, Validators.minLength(2)]),
          labName: fb.control(''),
          role: fb.control<string>('unknown'),
          phone: fb.control(''),
          country: fb.control<string>('EG'),
          city: fb.control(''),
          channel: fb.control<string>('facebook_group'),
          friendship: fb.control<string | null>(null),
          group: fb.control(''),
          pitch: fb.control(''),
          currentSystem: fb.control<string>('unknown'),
          currentSystemName: fb.control(''),
          branches: fb.control<number | string | null>(null),
          edition: fb.control<string>('unsure'),
          prospectState: fb.control<ProspectState>('messaged'),
          lostReason: fb.control<string | null>(null),
          lostDetail: fb.control(''),
          nextFollowUpOn: fb.control<string>(''),
          note: fb.control(''),
        });
      },
      load: () => {
        const { value, profileUrl } = inject<ProspectModalData>(DIALOG_DATA);
        // toForm runs outside the injection context, so the carry travels with the load.
        return value === 'new'
          ? of<LoadedProspect>({ row: null, carry: inject(ProspectEntryMemory).carry, profileUrl })
          : inject(ProspectsApi)
              .get(value)
              .pipe(map((row): LoadedProspect => ({ row, carry: null })));
      },
      toForm: ({ row, carry, profileUrl }) => {
        if (!row) {
          // A new one carries on from the last: same group, same message, same state.
          return {
            id: null,
            profileUrl: profileUrl ?? '',
            country: carry?.country ?? 'EG',
            channel: carry?.channel ?? 'facebook_group',
            group: carry?.group ?? '',
            pitch: carry?.pitch ?? '',
            prospectState: carry?.prospectState ?? 'messaged',
          };
        }
        return {
          id: row._id,
          profileUrl: row.profileUrl ?? '',
          name: row.name,
          labName: row.labName ?? '',
          role: row.role,
          phone: row.phone ?? '',
          country: row.country,
          city: row.city ?? '',
          channel: row.channel,
          friendship: row.friendship ?? null,
          group: row.group ?? '',
          pitch: row.pitch ?? '',
          currentSystem: row.currentSystem,
          currentSystemName: row.currentSystemName ?? '',
          branches: row.branches ?? null,
          edition: row.edition,
          prospectState: row.prospectState,
          lostReason: row.lostReason ?? null,
          lostDetail: row.lostDetail ?? '',
          nextFollowUpOn: row.nextFollowUpOn ?? '',
          note: row.note ?? '',
        };
      },
      submit: (value) => {
        const v = value as Record<string, unknown>;
        const api = inject(ProspectsApi);
        const memory = inject(ProspectEntryMemory);
        const state = v['prospectState'] as ProspectState;
        const lost = state === 'lost';
        const open = OPEN_STATES.includes(state);
        const branches = Number(v['branches']);
        const body: ProspectPayload = {
          name: String(v['name'] ?? '').trim(),
          profileUrl: text(v['profileUrl']),
          phone: text(v['phone']),
          labName: text(v['labName']),
          role: v['role'] as ProspectPayload['role'],
          country: String(v['country']),
          city: text(v['city']),
          channel: v['channel'] as ProspectPayload['channel'],
          friendship: (v['friendship'] as ProspectPayload['friendship']) || null,
          group: text(v['group']),
          pitch: text(v['pitch']),
          currentSystem: v['currentSystem'] as ProspectPayload['currentSystem'],
          currentSystemName: v['currentSystem'] === 'software' ? text(v['currentSystemName']) : null,
          branches: Number.isFinite(branches) && branches >= 1 ? Math.round(branches) : null,
          edition: v['edition'] as ProspectPayload['edition'],
          prospectState: state,
          lostReason: lost ? ((text(v['lostReason']) as ProspectPayload['lostReason']) ?? null) : null,
          lostDetail: lost ? text(v['lostDetail']) : null,
          nextFollowUpOn: open ? text(v['nextFollowUpOn']) : null,
          note: text(v['note']),
        };
        if (!v['id']) {
          memory.carry = {
            country: body.country,
            channel: body.channel,
            group: body.group ?? '',
            pitch: body.pitch ?? '',
            prospectState: body.prospectState,
          };
        }
        return v['id'] ? api.update(String(v['id']), body) : api.create(body);
      },
      successToastKey: 'portal.prospects.saved',
      embedded: true,
    }),
  ],
})
export class ProspectFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<LoadedProspect, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ProspectModalData>(DIALOG_DATA).value === 'new';
  private readonly editingId = this.isNew ? null : inject<ProspectModalData>(DIALOG_DATA).value;

  protected readonly states = PROSPECT_STATES;
  protected readonly reasons = LOST_REASONS;
  protected readonly roles = PROSPECT_ROLES;
  protected readonly channels = PROSPECT_CHANNELS;
  protected readonly systems = CURRENT_SYSTEMS;
  protected readonly editions = PROSPECT_EDITIONS;
  protected readonly countries = PROSPECT_COUNTRIES;
  protected readonly friendships = PROSPECT_FRIENDSHIPS;

  private readonly api = inject(ProspectsApi);
  private readonly memory = inject(ProspectEntryMemory);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /** "Add the next one" — a new form after this save, with the same group and message. */
  protected readonly again = new FormControl(this.isNew && this.memory.again, { nonNullable: true });

  protected readonly state = toSignal(
    this.form.get('prospectState')!.valueChanges.pipe(startWith(this.form.get('prospectState')!.value)),
    { initialValue: 'messaged' as ProspectState },
  );
  protected readonly friendship = toSignal(
    this.form.get('friendship')!.valueChanges.pipe(startWith(this.form.get('friendship')!.value)),
    { initialValue: null as string | null },
  );
  protected readonly system = toSignal(
    this.form.get('currentSystem')!.valueChanges.pipe(startWith(this.form.get('currentSystem')!.value)),
    { initialValue: 'unknown' },
  );

  /** Somebody already saved with this link or number. */
  protected readonly match = signal<ProspectMatch | null>(null);

  protected isOpen(state: ProspectState | null | undefined): boolean {
    return !!state && OPEN_STATES.includes(state);
  }

  constructor() {
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((row) => {
      this.memory.again = this.isNew && this.again.value;
      this.dialogRef.close(row ?? true);
    });

    // Asked while typed, settled for a moment: the link first, then the number.
    const profile = this.form.get('profileUrl')!;
    const phone = this.form.get('phone')!;
    merge(profile.valueChanges, phone.valueChanges)
      .pipe(
        debounceTime(400),
        map(() => ({ profileUrl: text(profile.value), phone: text(phone.value) })),
        distinctUntilChanged((a, b) => a.profileUrl === b.profileUrl && a.phone === b.phone),
        switchMap((probe) =>
          probe.profileUrl || probe.phone
            ? this.api.check({ ...probe, exclude: this.editingId }).pipe(
                map((answer) => answer.match),
                catchError(() => of(null)),
              )
            : of(null),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((match) => this.match.set(match));

    // A refusal must say why — the one thing the analysis is built on.
    this.form
      .get('prospectState')!
      .valueChanges.pipe(startWith(this.form.get('prospectState')!.value), takeUntilDestroyed(this.destroyRef))
      .subscribe((state) => {
        const reason = this.form.get('lostReason')!;
        reason.setValidators(state === 'lost' ? [Validators.required] : []);
        reason.updateValueAndValidity({ emitEvent: false });
      });
  }
}
