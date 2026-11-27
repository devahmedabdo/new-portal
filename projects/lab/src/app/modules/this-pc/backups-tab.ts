import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Card, Icon, Kpi, Option, SaControl, Select, Selection } from '@space/ui';

import {
  BACKUP_EVERY,
  BackupDesktop,
  BackupDestination,
  BackupDestinationRound,
  BackupEvery,
  BackupReport,
  BackupSettings,
  BackupsView,
  RestorableBackup,
} from '../../core/desktop/desktop';
import { ThisPcState } from './this-pc.state';

type DestinationForm = FormGroup<{
  id: FormControl<string>;
  kind: FormControl<'folder' | 'gdrive'>;
  path: FormControl<string>;
  keep: FormControl<number>;
}>;

/** The times a backup may start, on the half hour. */
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

/** Refusals worded in `lis.thisPc.backups.refused.*`; anything else is "failed: why". */
const KNOWN_REFUSALS = new Set(['folder-not-chosen', 'update-server', 'not-server', 'no-server', 'not-offered', 'unreachable', 'timeout', 'refused', 'bad-passphrase', 'unknown-backup', 'inside-server', 'not-a-drive', 'invalid']);

/**
 * The laboratory's backups, on the PC that runs its server (D34): how often
 * and from what time, how many to keep, the OTHER places a copy goes — a USB
 * stick or a disk, the laboratory's own Google Drive — and bringing one back.
 *
 * What this page sets, the INSTALLED server keeps and checks again (admin.js,
 * elevated: Windows asks on Save). Nothing secret passes through here: the
 * Drive's token goes from the shell to the server, and the recovery
 * passphrase typed for a restore no further than the server's restore.
 * A backup missed while the PC was off is made when it is next on — the
 * schedule says when one is due, not only the minute it starts.
 */
@Component({
  selector: 'app-this-pc-backups',
  imports: [TranslocoDirective, ReactiveFormsModule, DatePipe, Alert, Btn, Card, Icon, Kpi, Option, SaControl, Select, Selection],
  templateUrl: './backups-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BackupsTab {
  protected readonly state = inject(ThisPcState);
  private readonly transloco = inject(TranslocoService);
  /** The tab exists only with a shell that has these calls (`canManageBackups`). */
  private readonly bridge = this.state.bridge as BackupDesktop;

  protected readonly everyOptions = BACKUP_EVERY;
  protected readonly times = TIMES;
  protected readonly weekdays = [6, 0, 1, 2, 3, 4, 5];

  protected readonly view = signal<BackupsView | null>(null);
  protected readonly working = signal<'' | 'save' | 'now' | 'link' | 'unlink' | 'folder' | 'restore'>('');
  protected readonly message = signal('');
  protected readonly messageColor = signal<'success' | 'error' | 'neutral'>('neutral');
  protected readonly sameDiskWarning = signal(false);

  protected readonly restorable = signal<RestorableBackup[] | null>(null);
  protected readonly chosen = signal<RestorableBackup | null>(null);
  protected readonly restoreMessage = signal('');
  protected readonly restoreFailed = signal(false);
  protected readonly passphrase = new FormControl('', { nonNullable: true });

  protected readonly form = new FormGroup({
    enabled: new FormControl(true, { nonNullable: true }),
    every: new FormControl<BackupEvery>('daily', { nonNullable: true }),
    time: new FormControl('02:30', { nonNullable: true }),
    weekday: new FormControl(5, { nonNullable: true }),
    keep: new FormControl(14, { nonNullable: true }),
    destinations: new FormArray<DestinationForm>([]),
  });

  /** The server's report as it is now: the page's own poll keeps it fresh. */
  protected readonly report = computed<BackupReport | null>(() => {
    const live = this.state.server()?.backup;
    return live && Array.isArray(live.destinations) ? (live as BackupReport) : this.view()?.backup ?? null;
  });
  protected readonly ready = computed(() => this.view()?.ok === true);
  protected readonly driveLinked = computed(() => this.form.controls.destinations.controls.some((d) => d.controls.kind.value === 'gdrive') || !!this.report()?.destinations?.some((d) => d.kind === 'gdrive'));
  protected readonly everyValue = signal<BackupEvery>('daily');

  constructor() {
    this.form.controls.every.valueChanges.subscribe((every) => this.everyValue.set(every));
    void this.load();
  }

  protected async load(): Promise<void> {
    const view = await this.bridge.backups();
    this.view.set(view);
    if (view.backup && view.ok) this.adopt(view.backup);
    if (view.ok) await this.loadRestorable();
  }

  /** The form from the server's settings — after a load, or a save that changed them. */
  private adopt(report: BackupReport): void {
    this.form.patchValue({ enabled: report.enabled, every: report.every, time: report.time, weekday: report.weekday, keep: report.keep });
    this.everyValue.set(report.every);
    const list = this.form.controls.destinations;
    list.clear();
    for (const destination of report.destinations) list.push(this.destinationGroup(destination));
    this.form.markAsPristine();
  }

  private destinationGroup(destination: BackupDestination): DestinationForm {
    return new FormGroup({
      id: new FormControl(destination.id, { nonNullable: true }),
      kind: new FormControl<'folder' | 'gdrive'>(destination.kind, { nonNullable: true }),
      path: new FormControl(destination.kind === 'folder' ? destination.path : '', { nonNullable: true }),
      keep: new FormControl(destination.keep, { nonNullable: true }),
    });
  }

  /** A destination's last round, from the live report. */
  protected round(id: string): BackupDestinationRound | null {
    return this.report()?.destinations?.find((d) => d.id === id)?.last ?? null;
  }

  protected account(): string {
    return this.report()?.destinations?.find((d) => d.kind === 'gdrive')?.account ?? '';
  }

  private say(text: string, color: 'success' | 'error' | 'neutral' = 'neutral'): void {
    this.message.set(text);
    this.messageColor.set(color);
  }

  private refusal(result: { reason?: string; message?: string }): string {
    const reason = result.reason ?? 'failed';
    if (reason === 'cancelled') return '';
    return this.transloco.translate(`lis.thisPc.backups.refused.${KNOWN_REFUSALS.has(reason) ? reason : 'failed'}`, { why: result.message ?? reason });
  }

  private settings(now = false): BackupSettings {
    const value = this.form.getRawValue();
    return {
      enabled: value.enabled,
      every: value.every,
      time: value.time,
      weekday: Number(value.weekday),
      keep: Math.max(1, Math.min(365, Math.round(Number(value.keep) || 14))),
      destinations: value.destinations.map((d) =>
        d.kind === 'gdrive' ? { id: 'gdrive', kind: 'gdrive', keep: Math.max(1, Math.round(Number(d.keep) || 14)) } : { id: d.id, kind: 'folder', path: d.path, keep: Math.max(1, Math.round(Number(d.keep) || 14)) },
      ),
      ...(now ? { now: true } : {}),
    };
  }

  /** Saves the schedule and the places — Windows asks. */
  protected async save(now = false): Promise<void> {
    this.working.set('save');
    this.say('');
    try {
      const result = await this.bridge.saveBackups(this.settings(now));
      if (!result.ok) return this.say(this.refusal(result), 'error');
      this.form.markAsPristine();
      this.say(this.transloco.translate(now ? 'lis.thisPc.backups.savedAndAsked' : 'lis.thisPc.backups.saved'), 'success');
      await this.state.pollServer();
    } finally {
      this.working.set('');
    }
  }

  /** A backup now: with unsaved changes, they are saved with it (one Windows prompt, not two). */
  protected async backUpNow(): Promise<void> {
    if (this.form.dirty) return this.save(true);
    this.working.set('now');
    this.say('');
    try {
      const result = await this.bridge.backUpNow();
      if (!result.ok) return this.say(this.refusal(result), 'error');
      this.say(this.transloco.translate('lis.thisPc.backups.asked'), 'success');
      await this.state.pollServer();
    } finally {
      this.working.set('');
    }
  }

  /** A folder chosen in the shell's own dialog joins the list; saved with the rest. */
  protected async addFolder(): Promise<void> {
    this.working.set('folder');
    this.say('');
    try {
      const result = await this.bridge.chooseBackupFolder();
      if (!result.ok || !result.path) return this.say(this.refusal(result), 'error');
      const list = this.form.controls.destinations;
      if (list.controls.some((d) => d.controls.path.value.toLowerCase() === result.path!.toLowerCase())) return;
      list.push(this.destinationGroup({ id: `folder-${Date.now().toString(36)}`, kind: 'folder', path: result.path, keep: 7 }));
      list.markAsDirty();
      this.sameDiskWarning.set(result.sameDisk === true);
      this.say(this.transloco.translate('lis.thisPc.backups.folderAdded'), 'neutral');
    } finally {
      this.working.set('');
    }
  }

  protected removeDestination(index: number): void {
    const list = this.form.controls.destinations;
    if (list.at(index)?.controls.kind.value === 'gdrive') return void this.unlinkDrive();
    list.removeAt(index);
    list.markAsDirty();
  }

  /** The person signs in to Google in their browser; the server keeps the link and sends a first copy. */
  protected async linkDrive(): Promise<void> {
    if (this.form.dirty) {
      this.say(this.transloco.translate('lis.thisPc.backups.saveFirst'), 'error');
      return;
    }
    this.working.set('link');
    this.say(this.transloco.translate('lis.thisPc.backups.linking'));
    try {
      const result = await this.bridge.linkGoogleDrive();
      if (!result.ok) return this.say(this.refusal(result), result.reason === 'cancelled' ? 'neutral' : 'error');
      this.say(this.transloco.translate('lis.thisPc.backups.linked', { account: result.account || 'Google Drive' }), 'success');
      await this.load();
    } finally {
      this.working.set('');
    }
  }

  protected async unlinkDrive(): Promise<void> {
    this.working.set('unlink');
    this.say('');
    try {
      const result = await this.bridge.unlinkGoogleDrive();
      if (!result.ok) return this.say(this.refusal(result), 'error');
      this.say(this.transloco.translate('lis.thisPc.backups.unlinked'), 'neutral');
      await this.load();
    } finally {
      this.working.set('');
    }
  }

  protected async loadRestorable(): Promise<void> {
    const result = await this.bridge.restorableBackups();
    this.restorable.set(result.ok ? result.items ?? [] : []);
  }

  protected async chooseFile(): Promise<void> {
    const result = await this.bridge.chooseBackupFile();
    if (!result.ok || !result.item) {
      if (result.reason && result.reason !== 'cancelled') this.restoreMessage.set(this.refusal(result));
      return;
    }
    this.restorable.update((items) => [result.item!, ...(items ?? [])]);
    this.pick(result.item);
  }

  protected pick(backup: RestorableBackup): void {
    this.chosen.set(backup);
    this.passphrase.reset('');
    this.restoreMessage.set('');
    this.restoreFailed.set(false);
  }

  /** The shell asks first, then Windows; the passphrase goes no further than the server's restore. */
  protected async restore(): Promise<void> {
    const backup = this.chosen();
    if (!backup) return;
    this.working.set('restore');
    this.restoreFailed.set(false);
    this.restoreMessage.set(this.transloco.translate('lis.thisPc.backups.restoring'));
    try {
      const result = await this.bridge.restoreBackup({ id: backup.id, passphrase: this.passphrase.value });
      if (!result.ok) {
        this.restoreFailed.set(result.reason !== 'cancelled');
        this.restoreMessage.set(this.refusal(result));
        return;
      }
      this.passphrase.reset('');
      this.restoreMessage.set(this.transloco.translate('lis.thisPc.backups.restored'));
    } finally {
      this.working.set('');
    }
  }

  /** Where a backup in the list is. */
  protected sourceLabel(backup: RestorableBackup): string {
    if (backup.source === 'gdrive') return this.transloco.translate('lis.thisPc.backups.sources.gdrive', { account: backup.where });
    if (backup.source === 'local') return this.transloco.translate(backup.where ? `lis.thisPc.backups.sources.${backup.where}` : 'lis.thisPc.backups.sources.local');
    return this.transloco.translate(`lis.thisPc.backups.sources.${backup.source}`, { where: backup.where });
  }

  protected size(bytes: number): string {
    return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(0.1, bytes / 1024 ** 2).toFixed(1)} MB`;
  }

  /** A destination's state in a word: `ok`, `waiting` (nothing yet), or the reason. */
  protected roundState(id: string): string {
    const round = this.round(id);
    if (!round) return 'waiting';
    if (round.ok) return 'ok';
    return round.reason && ['not-connected', 'not-linked', 'relink', 'full', 'unreachable'].includes(round.reason) ? round.reason : 'failed';
  }
}
