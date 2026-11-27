import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  InjectionToken,
  WritableSignal,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { PermissionsService } from '@space/core-permissions';
import { LangService, localize } from '@space/core-translate';
import { Alert, Btn, Card, Icon, Loading, SaControl, Selection, ToastService, Tone } from '@space/ui';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { Observable, Subscription, finalize, map, startWith, tap } from 'rxjs';

import { AuthService } from '../../../core/auth/auth.service';
import { PERM } from '../../../core/permissions/perm-keys';
import { WhatsappApi } from '../data-access/whatsapp.api';
import {
  DEFAULT_RESULT_MESSAGE,
  QR_POLL_INTERVAL_MS,
  RESULT_MESSAGE_MAX_LENGTH,
  RESULT_MESSAGE_PLACEHOLDERS,
  ResultMessagePlaceholder,
  TRAIL_POLL_INTERVAL_MS,
  TRAIL_POLL_LIMIT_MS,
  WhatsappLinkState,
  WhatsappMessageRow,
  WhatsappSettings,
  WhatsappStatus,
  connectedPhone,
  isPendingDelivery,
  placeholderToken,
  renderResultMessage,
  withResultLink,
  resultMessageDate,
  whatsappLinkState,
} from '../data-access/whatsapp.models';
import { WhatsappDeliveryBadge } from '../shared/delivery-status';
import { WhatsappPairingPanel } from './whatsapp-pairing-panel';
import {
  countryCodeValidator,
  rememberedTestPhone,
  resultMessageValidator,
  sameSettings,
  settingsFormValue,
  settingsPayload,
} from './whatsapp-settings.helpers';
import { WhatsappTestModal, WhatsappTestModalData } from './whatsapp-test-modal';

/**
 * How long the page keeps polling a QR / a connecting number before it stops
 * and asks for a refresh. WhatsApp gives up on an unscanned QR by itself (the
 * gateway then reports `disconnected`), so this only bounds the odd case — a
 * gateway retrying a dropped connection with backoff for many minutes.
 */
export const LINK_WATCH_LIMIT_MS = 5 * 60_000;

/** Consecutive failed polls tolerated before the page stops and says so. */
const POLL_FAILURES_TOLERATED = 3;

/** Why the page has nothing to draw: it shows a panel instead. */
export interface WhatsappPageFailure {
  /** `plan` — 402, `unavailable` — 503, `error` — anything else. */
  kind: 'plan' | 'unavailable' | 'error';
  /** The server's own words, already translated (`x-lang`). */
  message: string;
}

/** What the server last said the settings are — the form's clean state, and what a save diffs against. */
interface SettingsHolder {
  saved: WritableSignal<WhatsappSettings | null>;
}
const SETTINGS_HOLDER = new InjectionToken<SettingsHolder>('WHATSAPP_SETTINGS_HOLDER');

/** `{{visitCode}}` in the preview — the shape a visit code has. */
const SAMPLE_VISIT_CODE = 'V-00001';
/** What `{{resultLink}}` looks like in the preview — the patient's real one is made per visit. */
const SAMPLE_RESULT_LINK = 'https://lab.spacea.dev/r/…';

/**
 * `/whatsapp` — the lab's WhatsApp number and how results go out on it
 * (FRONTEND.md §2 in `apps/tenant/src/modules/whatsapp`).
 *
 * ## One read draws the page
 *
 * `GET /whatsapp/status` answers everything: is WhatsApp available on this
 * server at all, is a number linked, is it online (with the QR while waiting
 * for a scan), and the wording and switches. `whatsappLinkState()` turns it into
 * the one state the connection card draws. `connect` and `logout` answer in the
 * same shape, so a command redraws the page from its own answer.
 *
 * A failed read is a PANEL, not a toast — the interceptor never toasts a GET:
 * 402 is the plan, 503 is the server (not configured, or the gateway down), and
 * anything else is shown with a retry.
 *
 * ## Watching a link
 *
 * While the card shows a QR or "connecting…", `/status` is polled every 3 s —
 * with a timeout rescheduled after each answer, so two reads never overlap and
 * none starts while a command is in flight. The QR image is simply the latest
 * answer's. The poll ends when the number opens (a toast), when the QR is gone
 * and it is `disconnected` ("the code expired"), after `LINK_WATCH_LIMIT_MS`,
 * or when the page is left.
 *
 * ## The form
 *
 * The settings travel inside the status, so the form has no `load` of its own:
 * it is seeded from each status while it is CLEAN (a poll never overwrites what
 * someone is typing) and saved with `PATCH /whatsapp/settings`, sending only
 * what changed. Without `whatsapp:update` it is disabled — the page is still
 * useful to read.
 */
@Component({
  selector: 'app-whatsapp-settings-page',
  templateUrl: './whatsapp-settings-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    DatePipe,
    TranslocoDirective,
    Alert,
    Btn,
    Card,
    Icon,
    Loading,
    SaControl,
    Selection,
    Tone,
    Form,
    FormSaveBar,
    WhatsappDeliveryBadge,
    WhatsappPairingPanel,
  ],
  providers: [
    { provide: SETTINGS_HOLDER, useFactory: (): SettingsHolder => ({ saved: signal(null) }) },
    provideFormStore<WhatsappSettings, WhatsappSettings>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          enabled: fb.control(false),
          attachPdf: fb.control(true),
          defaultCountryCode: fb.control('20', [Validators.required, countryCodeValidator]),
          resultMessage: fb.control('', resultMessageValidator),
        });
      },
      submit: (value) => {
        const holder = inject(SETTINGS_HOLDER);
        return inject(WhatsappApi).updateSettings(
          settingsPayload(value as Partial<WhatsappSettings>, holder.saved()),
        );
      },
      successToastKey: 'lis.whatsapp.settings.saved',
      embedded: true,
    }),
  ],
})
export class WhatsappSettingsPage {
  protected readonly MAX_MESSAGE = RESULT_MESSAGE_MAX_LENGTH;
  protected readonly PLACEHOLDERS = RESULT_MESSAGE_PLACEHOLDERS;
  protected readonly SAMPLE_VISIT_CODE = SAMPLE_VISIT_CODE;
  protected readonly placeholderToken = placeholderToken;

  private readonly api = inject(WhatsappApi);
  private readonly permissions = inject(PermissionsService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);
  private readonly modals = inject(ModalService);
  private readonly auth = inject(AuthService);
  private readonly lang = inject(LangService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly holder = inject(SETTINGS_HOLDER);

  protected readonly store = inject(FormStoreProvider) as FormStore<WhatsappSettings, WhatsappSettings>;
  protected readonly form = this.store.form;

  // ----- what the page draws ------------------------------------------------------

  /** The last `/status` answer (or `connect` / `logout`). Null until the first arrives. */
  protected readonly status = signal<WhatsappStatus | null>(null);
  /** A failed read with nothing to draw instead — the page shows a panel. */
  protected readonly failure = signal<WhatsappPageFailure | null>(null);
  /** A refresh that failed while a status is on screen — shown above it. */
  protected readonly refreshError = signal<string | null>(null);
  /** A `/status` read is in flight. */
  protected readonly refreshing = signal(false);
  /** `connect` or `logout` is in flight. */
  protected readonly command = signal<'connect' | 'logout' | null>(null);
  /** The QR / pairing code ran out before a phone used it. */
  protected readonly expired = signal(false);
  /** The poll hit `LINK_WATCH_LIMIT_MS` and stopped. */
  protected readonly watchStopped = signal(false);
  /** "Link with phone number instead" is open in place of the QR. */
  protected readonly pairing = signal(false);
  /** The last test message sent from here, followed to ✓✓. */
  protected readonly lastTest = signal<WhatsappMessageRow | null>(null);

  protected readonly linkState = computed<WhatsappLinkState>(() => whatsappLinkState(this.status()));
  protected readonly connection = computed(() => this.status()?.connection ?? null);
  protected readonly phone = computed(() => connectedPhone(this.status()));
  protected readonly accountName = computed(() => this.connection()?.me?.name?.trim() || null);
  /** The SAVED master switch — the warning beside an open number follows what the server holds. */
  protected readonly sendingEnabled = computed(() => Boolean(this.status()?.settings?.enabled));
  /** The gateway's word for the state, for the "not connected" wording. */
  protected readonly connectionStatus = computed(() => this.connection()?.connectionStatus ?? null);

  // Plain booleans: `PermissionsService.has()` answers once, and a session's
  // permissions do not change under an open page.
  protected readonly canCommand = this.permissions.has(PERM.whatsappCommand);
  protected readonly canUpdate = this.permissions.has(PERM.whatsappUpdate);
  protected readonly canCreate = this.permissions.has(PERM.whatsappCreate);

  // ----- the message and its preview ----------------------------------------------

  private readonly value = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue() as WhatsappSettings),
    ),
    { initialValue: this.form.getRawValue() as WhatsappSettings },
  );

  protected readonly messageLength = computed(() => String(this.value().resultMessage ?? '').trim().length);
  /** The preview shows the PDF bubble only when the report will actually go with the message. */
  protected readonly attachPdf = computed(() => Boolean(this.value().attachPdf));

  private readonly samplePatient = toSignal(
    this.transloco.selectTranslate('lis.whatsapp.settings.sample.patientName'),
    { initialValue: '' },
  );
  private readonly sampleLab = toSignal(
    this.transloco.selectTranslate('lis.whatsapp.settings.sample.labName'),
    { initialValue: '' },
  );

  /**
   * The message as a patient would get it — the server's own substitution
   * (`renderResultMessage`), fed sample values: the lab's REAL name as the
   * server would fill it (in the caller's language), today's date the way the
   * server writes `{{date}}`, and a made-up patient and visit.
   */
  protected readonly preview = computed(() =>
    withResultLink(
      renderResultMessage(this.value().resultMessage, {
        patientName: this.samplePatient(),
        visitCode: SAMPLE_VISIT_CODE,
        labName: localize(this.auth.tenantInfo()?.name, this.lang.lang()) || this.sampleLab(),
        date: resultMessageDate(new Date()),
        resultLink: SAMPLE_RESULT_LINK,
      }),
      this.value().resultMessage,
      SAMPLE_RESULT_LINK,
    ).trim(),
  );

  private readonly messageField = viewChild('messageField', { read: ElementRef });

  // ----- timers -------------------------------------------------------------------

  private statusRequest: Subscription | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pollFailures = 0;
  /** When the current watch began — for `LINK_WATCH_LIMIT_MS`. */
  private watchSince: number | null = null;
  /** A QR (or a pairing code) was on screen during this watch — so `disconnected` means it expired. */
  private sawCode = false;
  private testTimer: ReturnType<typeof setTimeout> | null = null;
  private testSince = 0;
  private destroyed = false;

  constructor() {
    if (!this.canUpdate) this.form.disable({ emitEvent: false });

    // The server's answer is the new clean state — including what it trimmed.
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      if (!saved) return;
      this.seedForm(saved, true);
      this.status.update((status) =>
        status ? { ...status, enabled: saved.enabled, settings: saved } : status,
      );
    });

    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.clearPoll();
      this.statusRequest?.unsubscribe();
      this.clearTestTimer();
    });

    this.fetchStatus();
  }

  // ----- reading the status -------------------------------------------------------

  /** The toolbar's refresh, and every panel's retry. Also restarts a watch that timed out. */
  protected refresh(): void {
    this.watchStopped.set(false);
    this.watchSince = null;
    this.fetchStatus();
  }

  /** One `/status` read — never two at once, and never over a command. */
  private fetchStatus(): void {
    if (this.destroyed || this.command()) return;
    if (this.statusRequest && !this.statusRequest.closed) return;
    this.clearPoll();
    this.refreshing.set(true);
    this.statusRequest = this.api.status().subscribe({
      next: (status) => {
        this.refreshing.set(false);
        this.pollFailures = 0;
        this.apply(status);
      },
      error: (error: unknown) => {
        this.refreshing.set(false);
        this.readFailed(error);
      },
    });
  }

  /**
   * Draw an answer, and decide whether to keep watching.
   *
   * `announce` — a `connect` that came back already open (a number resuming
   * its saved login) is a success worth saying, even though nothing was being
   * watched.
   */
  private apply(status: WhatsappStatus, announce = false): void {
    const before = this.status() ? this.linkState() : null;
    this.status.set(status);
    this.failure.set(null);
    this.refreshError.set(null);
    this.seedForm(status.settings);

    const state = whatsappLinkState(status);
    if (state === 'qr' || state === 'connecting') {
      if (state === 'qr' || this.pairing()) this.sawCode = true;
      this.expired.set(false);
      this.watchSince ??= Date.now();
      if (Date.now() - this.watchSince >= LINK_WATCH_LIMIT_MS) {
        this.watchStopped.set(true);
        return;
      }
      this.schedulePoll();
      return;
    }

    const wasWatching = before === 'qr' || before === 'connecting';
    const sawCode = this.sawCode;
    this.watchSince = null;
    this.sawCode = false;
    this.watchStopped.set(false);
    this.clearPoll();

    if (state === 'open') {
      this.pairing.set(false);
      this.expired.set(false);
      if (wasWatching || announce) {
        this.toaster.show({
          message: this.transloco.translate('lis.whatsapp.settings.connectedToast'),
          icon: 'circle-check',
          type: 'success',
        });
      }
    } else if (state === 'disconnected' && wasWatching && sawCode) {
      // The QR went away without anybody scanning it.
      this.expired.set(true);
      this.pairing.set(false);
    } else if (state !== 'disconnected') {
      this.expired.set(false);
    }
  }

  private readFailed(error: unknown): void {
    const failure = describeFailure(error, this.transloco.translate('common.loadError'));
    if (failure.kind !== 'error' || !this.status()) {
      // Nothing sensible to draw beside a 402 / 503, or when nothing was drawn yet.
      this.clearPoll();
      this.watchSince = null;
      this.status.set(null);
      this.failure.set(failure);
      return;
    }
    // A blip while a QR is up should not end the link attempt.
    const watching = this.linkState() === 'qr' || this.linkState() === 'connecting';
    this.pollFailures += 1;
    if (watching && this.pollFailures < POLL_FAILURES_TOLERATED) {
      this.schedulePoll();
      return;
    }
    this.pollFailures = 0;
    this.clearPoll();
    this.refreshError.set(failure.message);
  }

  private schedulePoll(): void {
    this.clearPoll();
    if (this.destroyed) return;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      // A command owns the status for now; its answer decides what comes next.
      if (this.command()) return;
      this.fetchStatus();
    }, QR_POLL_INTERVAL_MS);
  }

  private clearPoll(): void {
    if (this.pollTimer !== null) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  /** Before a command: no poll may land after its answer and draw an older state. */
  private quiet(): void {
    this.clearPoll();
    this.statusRequest?.unsubscribe();
    this.statusRequest = null;
    this.refreshing.set(false);
  }

  // ----- commands -------------------------------------------------------------------

  /** Link / Link again — `POST /whatsapp/connect`; normally answers with the QR. */
  protected connect(): void {
    if (this.command() || !this.canCommand) return;
    this.quiet();
    this.command.set('connect');
    this.expired.set(false);
    this.refreshError.set(null);
    this.api
      .connect()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (status) => {
          this.command.set(null);
          this.apply(status, true);
        },
        error: () => {
          // The interceptor has said why; read what the server now thinks.
          this.command.set(null);
          this.fetchStatus();
        },
      });
  }

  protected showPairing(): void {
    if (!this.canCommand) return;
    this.expired.set(false);
    this.pairing.set(true);
  }

  protected hidePairing(): void {
    this.pairing.set(false);
  }

  /** A code is out: the number is now waiting in `qr` — watch it like a QR. */
  protected pairingIssued(): void {
    this.sawCode = true;
    this.watchSince = null;
    this.watchStopped.set(false);
    this.fetchStatus();
  }

  /** Unlink — confirmed first; the dialog owns the wait and shows a refusal in place. */
  protected async unlink(): Promise<void> {
    if (this.command() || !this.canCommand) return;
    const outcome: { tried: boolean; status: WhatsappStatus | null } = { tried: false, status: null };
    const confirmed = await this.confirm.ask({
      titleKey: 'lis.whatsapp.settings.unlinkConfirm.title',
      messageKey: 'lis.whatsapp.settings.unlinkConfirm.message',
      confirmKey: 'lis.whatsapp.settings.unlinkConfirm.confirm',
      color: 'error',
      icon: 'unlink',
      action: (): Observable<WhatsappStatus> => {
        outcome.tried = true;
        this.quiet();
        this.command.set('logout');
        return this.api.logout().pipe(
          tap((status) => (outcome.status = status)),
          finalize(() => this.command.set(null)),
        );
      },
    });
    if (this.destroyed) return;
    if (!confirmed) {
      // A refused logout was dismissed: the number may have moved meanwhile.
      if (outcome.tried) this.fetchStatus();
      return;
    }
    this.toaster.show({
      message: this.transloco.translate('lis.whatsapp.settings.unlinkedToast'),
      icon: 'circle-check',
      type: 'success',
    });
    if (outcome.status) this.apply(outcome.status);
    else this.fetchStatus();
  }

  // ----- the test message -----------------------------------------------------------

  protected openTest(): void {
    if (!this.canCreate) return;
    const data: WhatsappTestModalData = { phone: userPhone(this.auth.user()) || rememberedTestPhone() };
    this.modals
      .open(WhatsappTestModal, { data }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((answer) => {
        if (answer && typeof answer === 'object') this.followTest(answer as WhatsappMessageRow);
      });
  }

  /**
   * Follow the test to ✓✓ — re-read its log row every 15 s while it is still
   * queued or sent, for five minutes at most. Receipts have no socket.
   */
  private followTest(row: WhatsappMessageRow): void {
    this.clearTestTimer();
    this.lastTest.set(row);
    this.testSince = Date.now();
    this.scheduleTestPoll();
  }

  private scheduleTestPoll(): void {
    const row = this.lastTest();
    if (this.destroyed || !row?._id || !isPendingDelivery(row.deliveryStatus)) return;
    if (Date.now() - this.testSince >= TRAIL_POLL_LIMIT_MS) return;
    this.testTimer = setTimeout(() => {
      this.testTimer = null;
      this.api
        .get(row._id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (fresh) => {
            this.lastTest.set(fresh);
            this.scheduleTestPoll();
          },
          // A read that fails leaves the last known state; the log has the rest.
          error: () => undefined,
        });
    }, TRAIL_POLL_INTERVAL_MS);
  }

  private clearTestTimer(): void {
    if (this.testTimer !== null) clearTimeout(this.testTimer);
    this.testTimer = null;
  }

  // ----- the form -------------------------------------------------------------------

  /**
   * Seed the form from the server's settings — only while nobody is editing,
   * and only when they differ from what is already there (a 3 s poll would
   * otherwise rewrite the form under the cursor for nothing).
   */
  private seedForm(settings: WhatsappSettings | null | undefined, force = false): void {
    if (!settings) return;
    const next = settingsFormValue(settings);
    const saved = this.holder.saved();
    if (!force && saved && sameSettings(saved, next)) return;
    if (!force && saved && this.store.dirty()) return;
    this.holder.saved.set(next);
    this.form.patchValue(next);
    this.store.markSaved();
  }

  /**
   * An insert-chip: the placeholder goes in at the caret (replacing a
   * selection), and the caret lands after it with the focus kept in the text —
   * so the next word can simply be typed. `(mousedown)` on the chip prevents the
   * textarea from losing focus in the first place.
   */
  protected insertPlaceholder(name: ResultMessagePlaceholder): void {
    const control = this.form.controls['resultMessage'];
    if (!control || control.disabled) return;
    const token = placeholderToken(name);
    const current = String(control.value ?? '');
    const area = this.textarea();
    const start = area ? area.selectionStart : current.length;
    const end = area ? area.selectionEnd : current.length;
    const next = current.slice(0, start) + token + current.slice(end);
    control.setValue(next);
    control.markAsDirty();
    control.markAsTouched();
    if (!area) return;
    // Written here as well as through the control: `sa-control` repaints its
    // textarea on the next check, and the caret has to be placed after the text
    // exists — the same value written again later does not move it.
    area.value = next;
    const caret = start + token.length;
    area.focus();
    area.setSelectionRange(caret, caret);
  }

  /** Back to the server's default wording (still a change to save). */
  protected restoreDefaultMessage(): void {
    const control = this.form.controls['resultMessage'];
    if (!control || control.disabled) return;
    control.setValue(DEFAULT_RESULT_MESSAGE);
    control.markAsDirty();
  }

  private textarea(): HTMLTextAreaElement | null {
    const host = this.messageField()?.nativeElement as HTMLElement | undefined;
    return host?.querySelector('textarea') ?? null;
  }
}

/**
 * A failed read, as the page shows it. The interceptor turns HTTP errors into
 * `ApiError`s; a raw `HttpErrorResponse` is understood too, so the page reads
 * the same with or without it.
 */
export function describeFailure(error: unknown, fallback: string): WhatsappPageFailure {
  const status =
    error instanceof ApiError ? error.status : error instanceof HttpErrorResponse ? error.status : 0;
  const message =
    (error instanceof ApiError && error.message.trim()) ||
    (error instanceof HttpErrorResponse &&
      typeof error.error === 'object' &&
      error.error !== null &&
      typeof (error.error as { message?: unknown }).message === 'string' &&
      String((error.error as { message: string }).message).trim()) ||
    fallback;
  if (status === 402) return { kind: 'plan', message };
  if (status === 503) return { kind: 'unavailable', message };
  return { kind: 'error', message };
}

/**
 * The signed-in user's own number, if the session carries one. `AuthUser` has
 * no phone today; read defensively so the dialog picks it up the day it does.
 */
function userPhone(user: unknown): string {
  const phone = (user as { phone?: unknown } | null)?.phone;
  return typeof phone === 'string' ? phone.trim() : '';
}
