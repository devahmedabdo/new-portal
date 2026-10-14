import { DIALOG_DATA } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of, tap } from 'rxjs';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { DowntimeEventsApi } from '../data-access/maintenance.api';
import {
  DowntimeEventPayload,
  DowntimeEventRow,
  formatDuration,
} from '../data-access/maintenance.models';

interface EventModalData {
  value: string;
}

/**
 * "Now", in the shape the datepicker round-trips.
 *
 * `toISOString()` is UTC with a `Z`, which this picker does not accept as an
 * input value — the smoke test caught it as an "Invalid Date" thrown the moment
 * the modal opened. The picker emits `yyyy-MM-dd'T'HH:mm:ss` in local time, so
 * a pre-filled value has to be written the same way or the form cannot load what
 * it would itself save.
 */
function localNow(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  );
}

/** Carries the loaded row out of `load`, which the FormStore does not expose. */
interface EventHolder {
  row: DowntimeEventRow | null;
}

/**
 * An `InjectionToken`, never a bare `Symbol`.
 *
 * Angular stamps `__NG_ELEMENT_ID__` onto a DI token, which throws on a symbol —
 * and the failure is at modal-open time, so the dialog simply never appears.
 */
const EVENT_HOLDER = new InjectionToken<EventHolder>('downtime-event-holder', {
  providedIn: 'root',
  factory: () => ({ row: null }),
});

/**
 * Record or correct a stoppage.
 *
 * ## Leaving the end blank means the machine is still down
 *
 * That is the normal way one is recorded from the floor: the operator writes it
 * down as the machine stops and closes it when it restarts. So the end is
 * optional, and the form says what leaving it blank means rather than letting
 * somebody discover it.
 *
 * A machine can only have ONE open stoppage. The server refuses a second with
 * `machineAlreadyDown` — that is not an error to hide, it is the answer to "why
 * will this not save", so it renders as the server's own message.
 *
 * ## Nothing here sends a duration, a cost, or a snapshot
 *
 * All three are the server's: the duration is arithmetic, the cost is that times
 * a rate, and the snapshot is taken at close so a later rate change cannot
 * re-price history. A form that could set the machine's hourly rate on a
 * stoppage could price its own downtime.
 */
@Component({
  selector: 'app-downtime-event-form-modal',
  templateUrl: './downtime-event-form-modal.html',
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
    Datepicker,
    Alert,
  ],
  providers: [
    provideFormStore<DowntimeEventRow | null, DowntimeEventRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          machineId: fb.control<ObjectId | null>(null, Validators.required),
          reasonId: fb.control<ObjectId | null>(null, Validators.required),
          startedAt: fb.control<string | null>(null, Validators.required),
          endedAt: fb.control<string | null>(null),
          reportedById: fb.control<ObjectId | null>(null),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<EventModalData>(DIALOG_DATA);
        if (value === 'new') return of(null);

        const holder = inject(EVENT_HOLDER);
        return inject(DowntimeEventsApi)
          .get(value)
          .pipe(tap((row) => (holder.row = row)));
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              machineId: row.machineId,
              reasonId: row.reasonId,
              startedAt: row.startedAt,
              endedAt: row.endedAt ?? null,
              reportedById: row.reportedById ?? null,
              notes: row.notes ?? '',
            }
          : {
              id: null,
              code: '',
              machineId: null,
              reasonId: null,
              // Now, because a stoppage is almost always keyed as it happens.
              // The server refuses a future start, so a default of "now" is the
              // only one that is always valid.
              startedAt: localNow(),
              endedAt: null,
              reportedById: null,
              notes: '',
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(DowntimeEventsApi);

        const body: DowntimeEventPayload = {
          machineId: v.machineId,
          reasonId: v.reasonId,
          startedAt: v.startedAt,
          // Sent only when set. An empty string would parse as an invalid date;
          // omitting it is what "still down" means.
          ...(v.endedAt ? { endedAt: v.endedAt } : {}),
          ...(v.reportedById ? { reportedById: v.reportedById } : {}),
          notes: String(v.notes ?? '').trim(),
        };

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.downtimeEvents.saved',
      embedded: true,
    }),
  ],
})
export class DowntimeEventFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    DowntimeEventRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<EventModalData>(DIALOG_DATA).value === 'new';

  private readonly holder = inject(EVENT_HOLDER);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Bumped on every form change.
   *
   * A reactive form is not a signal, so a `computed` reading `getRawValue()`
   * would be evaluated once and never again. This is the same device the cutting
   * order's live trim preview uses.
   */
  private readonly formTick = signal(0);

  /**
   * The duration the current values imply.
   *
   * A preview, not a field: shown so somebody keying a stoppage after the fact
   * can see that 08:00 to 08:15 is fifteen minutes rather than fifteen hours,
   * which is the commonest mis-key on this form. Null when the end is blank —
   * that is "still down", not an error.
   */
  protected readonly preview = computed(() => {
    this.formTick();
    const value = this.form.getRawValue() as any;
    if (!value?.startedAt || !value?.endedAt) return null;
    const start = new Date(value.startedAt).getTime();
    const end = new Date(value.endedAt).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
    return formatDuration((end - start) / 60000);
  });

  /**
   * The end is before the start.
   *
   * The server refuses it (`downtimeEndsBeforeStart`), but saying so while
   * somebody types is the difference between a correction and a failed save.
   */
  protected readonly endsBeforeStart = computed(() => {
    this.formTick();
    const value = this.form.getRawValue() as any;
    if (!value?.startedAt || !value?.endedAt) return false;
    return new Date(value.endedAt).getTime() <= new Date(value.startedAt).getTime();
  });

  /** True while the loaded row has no end — the machine is still down. */
  protected readonly wasOpen = computed(() => {
    this.formTick();
    return !!this.holder.row && !this.holder.row.endedAt;
  });

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.formTick.update((n) => n + 1));
  }
}
