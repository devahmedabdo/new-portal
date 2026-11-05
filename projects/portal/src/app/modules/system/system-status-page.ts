import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Badge, Btn, Icon } from '@space/ui';

import { CapacityMeter } from './components/capacity-meter';
import { LatencySparkline } from './components/latency-sparkline';
import { PlatformMap } from './components/platform-map';
import { PartState, ServiceKey, SystemStatus, SystemStatusApi } from './data-access/system-status.api';
import {
  compact,
  durationParts,
  formatBytes,
  fullness,
  hitRate,
  opsPerSecond,
  partCount,
  percent,
  Reading,
  REFRESH_MS,
  STATE_ICON,
  STATE_TONE,
  TimedKey,
  VERDICT_ICON,
  VERDICT_TONE,
  withReading,
} from './system-status';

/** Whole class strings per verdict, so Tailwind finds them. */
const HERO: Record<string, { panel: string; orb: string; ring: string }> = {
  primary: { panel: 'border-primary-200 bg-primary-50 dark:border-primary-900 dark:bg-primary-950', orb: 'bg-primary-500', ring: 'bg-primary-400' },
  warning: { panel: 'border-warning-200 bg-warning-50 dark:border-warning-900 dark:bg-warning-950', orb: 'bg-warning-500', ring: 'bg-warning-400' },
  error: { panel: 'border-error-200 bg-error-50 dark:border-error-900 dark:bg-error-950', orb: 'bg-error-500', ring: 'bg-error-400' },
  neutral: { panel: 'border-edge bg-panel-secondary', orb: 'bg-neutral-500', ring: 'bg-neutral-400' },
};

/** Each service's icon, as on the map. */
const SERVICE_ICON: Record<ServiceKey, string> = { admin: 'settings', lab: 'flask', whatsapp: 'whatsapp', party: 'tv', worker: 'workflow' };

/**
 * `/system` — the platform's servers, live (admin `GET /system/status`, needs
 * `system:view`).
 *
 * Top to bottom: one verdict for the whole platform; a map of who depends on
 * whom; a card per service with its answer time over the last five minutes; the
 * two stores (MongoDB, Redis); the job queues and whether a worker takes them;
 * and the machine the admin API runs on.
 *
 * It looks again every 10 s while the tab is in view, and can be paused. When
 * the admin API itself stops answering, the page keeps what it last saw — dimmed,
 * with its time — and says so, rather than going blank.
 */
@Component({
  selector: 'app-system-status-page',
  templateUrl: './system-status-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, NgTemplateOutlet, Alert, Badge, Btn, Icon, CapacityMeter, LatencySparkline, PlatformMap],
})
export class SystemStatusPage {
  private readonly api = inject(SystemStatusApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly STATE_ICON = STATE_ICON;
  protected readonly LEGEND: PartState[] = ['up', 'degraded', 'down', 'unconfigured'];
  protected readonly STATE_TONE = STATE_TONE;
  protected readonly SERVICE_ICON = SERVICE_ICON;
  protected readonly formatBytes = formatBytes;
  protected readonly compact = compact;
  protected readonly durationParts = durationParts;
  protected readonly fullness = fullness;
  protected readonly percent = percent;
  protected readonly REFRESH_S = REFRESH_MS / 1000;

  protected readonly status = signal<SystemStatus | null>(null);
  protected readonly history = signal<Partial<Record<TimedKey, Reading[]>>>({});
  /** MongoDB's operations per second, from the last two readings. */
  protected readonly mongoOps = signal<number | null>(null);
  /** Why the last look failed, while it is the latest word. */
  protected readonly failure = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly paused = signal(false);
  protected readonly now = signal(Date.now());
  protected readonly nextAt = signal<number | null>(null);
  /** The card a map node pointed at, lit for a moment. */
  protected readonly lit = signal<string | null>(null);

  private timer: ReturnType<typeof setTimeout> | null = null;

  protected readonly verdict = computed(() => (this.failure() ? 'unreachable' : (this.status()?.verdict ?? null)));
  protected readonly tone = computed(() => VERDICT_TONE[this.verdict() ?? 'unreachable']);
  protected readonly hero = computed(() => HERO[this.tone()]);
  protected readonly verdictIcon = computed(() => VERDICT_ICON[this.verdict() ?? 'unreachable']);
  protected readonly counts = computed(() => {
    const status = this.status();
    return status ? partCount(status) : null;
  });
  protected readonly secondsAgo = computed(() => {
    const status = this.status();
    return status ? Math.max(0, Math.round((this.now() - Date.parse(status.checkedAt)) / 1000)) : null;
  });
  protected readonly secondsLeft = computed(() => {
    const next = this.nextAt();
    return next === null ? null : Math.max(0, Math.ceil((next - this.now()) / 1000));
  });
  /** The countdown ring's arc: full when a look has just been taken. */
  protected readonly countdownDash = computed(() => {
    const left = this.secondsLeft();
    const circumference = 2 * Math.PI * 9;
    return `${left === null ? 0 : (left / this.REFRESH_S) * circumference} ${circumference}`;
  });

  protected readonly services = computed(() => this.status()?.services ?? []);
  protected readonly redisHitRate = computed(() => {
    const redis = this.status()?.redis;
    return redis ? percent(hitRate(redis.hits, redis.misses)) : null;
  });
  protected readonly queueTotals = computed(() => {
    const items = this.status()?.queues.items ?? [];
    return {
      workers: items.reduce((most, q) => Math.max(most, q.workers), 0),
      waiting: items.reduce((sum, q) => sum + q.waiting + q.delayed, 0),
      failed: items.reduce((sum, q) => sum + q.failed, 0),
    };
  });
  protected readonly host = computed(() => {
    const host = this.status()?.host;
    if (!host) return null;
    return {
      ...host,
      diskUsed: host.disk ? fullness(host.disk.totalBytes - host.disk.freeBytes, host.disk.totalBytes) : null,
      memoryUsed: fullness(host.memory.totalBytes - host.memory.freeBytes, host.memory.totalBytes),
      // The run queue per CPU over the last minute: 1 means every CPU busy.
      load: host.loadAvg ? fullness(host.loadAvg[0], host.cpus) : null,
    };
  });

  constructor() {
    const tick = setInterval(() => this.now.set(Date.now()), 1000);
    const visibility = () => {
      if (document.hidden) this.stopTimer();
      else if (!this.paused()) this.refresh();
    };
    document.addEventListener('visibilitychange', visibility);
    this.destroyRef.onDestroy(() => {
      clearInterval(tick);
      this.stopTimer();
      document.removeEventListener('visibilitychange', visibility);
    });
    this.refresh();
  }

  protected refresh(): void {
    this.stopTimer();
    this.loading.set(true);
    this.api
      .status()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (status) => {
          this.mongoOps.set(opsPerSecond(this.status(), status) ?? this.mongoOps());
          this.status.set(status);
          this.history.update((history) => withReading(history, status));
          this.failure.set(null);
          this.settle();
        },
        error: (error: unknown) => {
          this.failure.set((error as { message?: string })?.message || 'no answer');
          this.settle();
        },
      });
  }

  protected togglePause(): void {
    this.paused.update((paused) => !paused);
    if (this.paused()) this.stopTimer();
    else this.refresh();
  }

  /** From the map: bring that part's card into view, and light it. */
  protected show(key: string): void {
    const card = document.getElementById(`part-${key}`);
    card?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    card?.focus({ preventScroll: true });
    this.lit.set(key);
    setTimeout(() => this.lit.update((current) => (current === key ? null : current)), 1600);
  }

  protected readingsOf(key: string): Reading[] {
    return this.history()[key as TimedKey] ?? [];
  }

  /** Whether a service's answer time means anything: the admin API is this page's own server. */
  protected timed(key: ServiceKey): boolean {
    return key === 'lab' || key === 'whatsapp' || key === 'party';
  }

  protected partTone(state: PartState) {
    return STATE_TONE[state];
  }

  private settle(): void {
    this.loading.set(false);
    if (this.paused() || document.hidden) {
      this.nextAt.set(null);
      return;
    }
    this.nextAt.set(Date.now() + REFRESH_MS);
    this.timer = setTimeout(() => this.refresh(), REFRESH_MS);
  }

  private stopTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.nextAt.set(null);
  }
}
