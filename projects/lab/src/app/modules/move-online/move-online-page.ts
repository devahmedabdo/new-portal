import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Observable } from 'rxjs';
import { Alert, Btn, Card, Icon, SaControl } from '@space/ui';

import { MoveOnlineApi, MoveStatus, MoveStep, STEPS, reached } from './data-access/move-online.api';

const POLL_MS = 1500;

/** Refusals the server names by field, worded in `lis.moveOnline.refused.*`. */
const KNOWN_REASONS = new Set(['key.invalid', 'key.insecure', 'key.other-laboratory', 'key.refused', 'key.unreachable', 'code.mismatch']);

/**
 * `/move-online` — moving this offline laboratory online, one deliberate step
 * at a time: connect with the platform's key, check, back up, rehearse, copy
 * (from here the laboratory is read-only), verify, switch.
 *
 * Every step runs on the server (`/offline-migration`) and survives this page
 * being closed; the page only starts steps and follows them. Nothing it does
 * deletes anything on this server.
 */
@Component({
  selector: 'app-move-online-page',
  imports: [TranslocoDirective, ReactiveFormsModule, Alert, Btn, Card, Icon, SaControl, DatePipe, DecimalPipe],
  templateUrl: './move-online-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MoveOnlinePage {
  private readonly api = inject(MoveOnlineApi);
  private readonly destroyRef = inject(DestroyRef);
  private timer: ReturnType<typeof setTimeout> | null = null;

  protected readonly STEPS = STEPS;
  protected readonly status = signal<MoveStatus | null>(null);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  /**
   * A refusal of the request itself: `reason` (`key.other-laboratory`,
   * `code.mismatch`, …) when the server named one — said in the page's words —
   * else the server's own message.
   */
  protected readonly refused = signal<{ reason: string | null; message: string } | null>(null);

  protected readonly key = new FormControl('', { nonNullable: true });
  protected readonly passphrase = new FormControl('', { nonNullable: true });
  protected readonly code = new FormControl('', { nonNullable: true });

  protected readonly stage = computed(() => this.status()?.stage ?? null);
  protected readonly running = computed(() => this.status()?.running ?? null);
  protected readonly completed = computed(() => this.stage() === 'completed');

  /** The one step the page offers now. */
  protected readonly next = computed<MoveStep | null>(() => {
    switch (this.stage()) {
      case null:
        return 'connect';
      case 'connected':
        return 'check';
      case 'checked':
        return 'backup';
      case 'backed-up':
        return 'rehearse';
      case 'rehearsed':
      case 'moving':
        return 'move';
      case 'moved':
        return 'verify';
      case 'verified':
        return 'switch';
      default:
        return null;
    }
  });

  protected readonly canCancel = computed(() => this.stage() !== null && !this.completed() && !this.running());

  protected readonly progress = computed(() => {
    const p = this.running()?.progress;
    return p && p.total > 0 ? Math.min(100, Math.round((p.done * 100) / p.total)) : null;
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.stopPolling());
    this.load();
  }

  /** done · current · waiting, for the list of steps. */
  protected stateOf(step: MoveStep, after: Parameters<typeof reached>[0]): 'done' | 'current' | 'waiting' {
    if (this.next() === step) return 'current';
    return reached(this.stage()) >= reached(after) ? 'done' : 'waiting';
  }

  private load(): void {
    this.api
      .status()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (status) => this.show(status),
        error: () => this.loading.set(false),
      });
  }

  private show(status: MoveStatus): void {
    this.status.set(status);
    this.loading.set(false);
    this.stopPolling();
    if (status.running) this.timer = setTimeout(() => this.load(), POLL_MS);
  }

  private stopPolling(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private send(request: Observable<MoveStatus>, after?: () => void): void {
    this.busy.set(true);
    this.refused.set(null);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (status) => {
        this.busy.set(false);
        after?.();
        this.show(status);
      },
      error: (error: { message?: string; errors?: Record<string, string[] | string> }) => {
        this.busy.set(false);
        const [field, value] = Object.entries(error?.errors ?? {})[0] ?? [];
        const code = Array.isArray(value) ? value[0] : value;
        this.refused.set({ reason: field && code && KNOWN_REASONS.has(`${field}.${code}`) ? `${field}.${code}` : null, message: error?.message ?? '' });
      },
    });
  }

  protected connect(): void {
    const key = this.key.value.trim();
    if (!key) return;
    this.send(this.api.connect(key), () => this.key.reset());
  }

  protected run(step: Exclude<MoveStep, 'connect'>): void {
    const body = step === 'backup' ? { passphrase: this.passphrase.value } : step === 'move' || step === 'switch' ? { code: this.code.value } : {};
    this.send(this.api.run(step, body), () => {
      this.passphrase.reset();
      this.code.reset();
    });
  }

  protected cancel(): void {
    this.send(this.api.cancel());
  }
}
