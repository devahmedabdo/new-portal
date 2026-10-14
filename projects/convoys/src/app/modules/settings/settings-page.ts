import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { ThemeMode, ThemeService } from '@space/core-bootstrap';
import { LangService } from '@space/core-translate';
import { ConfirmService } from '@space/ui-modal';
import { Alert, Btn, Card, Icon, Option, SaControl, Select, Selection } from '@space/ui';
import { of, tap } from 'rxjs';

import { BackupService } from '../../core/data/backup.service';
import { ConvoysStore, todayIso } from '../../core/data/convoys.store';
import { SettingsStore } from '../../core/data/settings.store';
import { TestsStore } from '../../core/data/tests.store';
import { VisitsStore } from '../../core/data/visits.store';
import { SoundService } from '../../core/feedback/sound.service';
import { PwaService } from '../../core/pwa/pwa.service';
import { readTextFile } from '../../core/utils/save-file';
import { Toaster } from '../../shared/toaster';

/**
 * Settings (`/settings`).
 *
 * The old screen was four buttons that pushed raw `localStorage` strings in and
 * out of files, with no validation and an `alert()` for feedback: importing the
 * wrong file replaced the price list with whatever it contained. Restore is a
 * confirmed, validated operation on a real backup format here, and the two
 * legacy imports are kept separately for the files the previous app produced.
 */
@Component({
  selector: 'app-settings-page',
  templateUrl: './settings-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    FormsModule,
    TranslocoDirective,
    Card,
    Btn,
    Icon,
    Alert,
    SaControl,
    Select,
    Option,
    Selection,
  ],
})
export class SettingsPage {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly settings = inject(SettingsStore);
  private readonly backup = inject(BackupService);
  private readonly convoys = inject(ConvoysStore);
  private readonly visits = inject(VisitsStore);
  private readonly tests = inject(TestsStore);
  private readonly theme = inject(ThemeService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(Toaster);

  protected readonly lang = inject(LangService);
  protected readonly pwa = inject(PwaService);
  protected readonly sound = inject(SoundService);

  protected readonly form = this.fb.group({
    labName: this.fb.control(this.settings.settings().labName),
    phone: this.fb.control(this.settings.settings().phone),
    address: this.fb.control(this.settings.settings().address),
    receiptNote: this.fb.control(this.settings.settings().receiptNote),
  });

  protected readonly themeMode = this.theme.mode;

  protected readonly counts = computed(() => ({
    convoys: this.convoys.all().length,
    visits: this.visits.all().length,
    tests: this.tests.all().length,
  }));

  /** Recomputed after each write so the figure is never a stale one. */
  protected readonly usage = signal(this.backup.usageBytes());

  protected readonly usageLabel = computed(() => {
    const bytes = this.usage();
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  });

  protected save(): void {
    this.settings.save(this.form.getRawValue());
    this.toaster.success('cv.settings.saved');
  }

  /** The switch is display-only; the row owns the toggle. */
  protected toggleSound(): void {
    this.sound.setEnabled(!this.sound.enabled());
  }

  protected setTheme(mode: string): void {
    this.theme.set(mode as ThemeMode);
  }

  protected download(): void {
    this.backup.download();
  }

  protected async restore(input: HTMLInputElement): Promise<void> {
    const text = await readTextFile(input);
    if (text === null) return;

    // Read and validated BEFORE the confirmation: being asked to confirm
    // replacing everything, and only then told the file was unreadable, is the
    // wrong order to discover it in.
    let file: ReturnType<BackupService['parse']>;
    try {
      file = this.backup.parse(text);
    } catch {
      this.toaster.error('cv.settings.invalidFile');
      return;
    }

    const ok = await this.confirm.ask({
      titleKey: 'cv.settings.restoreTitle',
      messageKey: 'cv.settings.restoreMessage',
      color: 'warning',
      action: () => of(null).pipe(tap(() => this.backup.restore(file))),
    });
    if (!ok) return;

    this.usage.set(this.backup.usageBytes());
    this.toaster.success('cv.settings.restored');
  }

  protected async importLegacyTests(input: HTMLInputElement): Promise<void> {
    const text = await readTextFile(input);
    if (text === null) return;
    try {
      const count = this.tests.importRows(JSON.parse(text));
      this.usage.set(this.backup.usageBytes());
      this.toaster.success('cv.settings.imported', { count });
    } catch {
      this.toaster.error('cv.settings.invalidFile');
    }
  }

  protected async importLegacyVisits(input: HTMLInputElement): Promise<void> {
    const text = await readTextFile(input);
    if (text === null) return;
    try {
      const name = `${this.lang.lang() === 'en' ? 'Imported' : 'مستورد'} ${todayIso()}`;
      const count = this.backup.importLegacyVisits(text, name);
      this.usage.set(this.backup.usageBytes());
      this.toaster.success('cv.settings.imported', { count });
    } catch {
      this.toaster.error('cv.settings.invalidFile');
    }
  }

  protected reset(): void {
    void this.confirm
      .ask({
        titleKey: 'cv.settings.resetTitle',
        messageKey: 'cv.settings.resetMessage',
        color: 'error',
        action: () => of(null).pipe(tap(() => this.backup.reset())),
      })
      .then((ok) => {
        if (!ok) return;
        this.usage.set(this.backup.usageBytes());
        this.toaster.deleted('cv.settings.resetDone');
      });
  }
}
