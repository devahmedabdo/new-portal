import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Card, SaControl, Selection } from '@space/ui';
import { debounceTime, distinctUntilChanged, from, map, of, switchMap } from 'rxjs';

import { ActivationOutcome, Identified, InstallInput } from '../../core/desktop/desktop';
import { SetupState } from './setup.state';

const LOG_POLL_MS = 1500;
/** How long typing pauses before the key is looked up — online, for an activation key. */
const IDENTIFY_AFTER_MS = 600;

/** The fields the installer refuses by name, as `lis.setup.install.problems.*` words them. */
const PROBLEM_FIELDS = ['setupKey', 'username', 'ownerPassword', 'ownerPasswordAgain', 'backupUsername', 'backupPassword', 'backupPasswordAgain', 'passphrase', 'passphraseAgain', 'mongod'] as const;
/** Why an installation did not happen, as `lis.setup.install.failed.*` words them; anything else is "failed: why". */
const FAILURES = new Set(['installed', 'no-media', 'no-winsw', 'invalid', 'cancelled', 'refused']);
/** Why a key names no laboratory, as `lis.setup.install.keyFailed.*` words them. */
const KEY_REFUSALS = new Set(['unknown', 'revoked', 'used', 'moved', 'unreachable', 'invalid']);
/** Why online activation did not finish, as `lis.setup.install.activationReasons.*` words them. */
const ACTIVATION_REASONS = new Set(['unreachable', 'used', 'revoked', 'unknown', 'not-answering']);

/**
 * Installing the laboratory server on this PC. The server is the one the app
 * carries (`media.bundled`), or the installation media chosen — checked as it
 * is chosen (its signature) and every file again before anything runs.
 *
 * One field names the laboratory: the ACTIVATION key from the supplier
 * (`SLK-…`, looked up online as it is typed — and the server licensed online
 * once installed), or a setup key, for a laboratory with no internet (its
 * licence then installed by hand). Then the laboratory's owner and a backup
 * administrator, the recovery passphrase that opens the backups, and — only
 * when the media carries none — the MongoDB to use. Windows asks for
 * administrator rights; the installer's own lines show while it runs.
 *
 * The passwords and the passphrase leave the form only for the installer (and,
 * for online activation, this PC's own server), and are cleared after.
 */
@Component({
  selector: 'app-setup-install',
  imports: [TranslocoDirective, ReactiveFormsModule, Alert, Btn, Card, SaControl, Selection],
  templateUrl: './install-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstallPanel {
  protected readonly state = inject(SetupState);
  private readonly transloco = inject(TranslocoService);

  /** The laboratory's other PCs will reach it on the network (the host edition). */
  readonly forNetwork = input(false);

  protected readonly form = new FormGroup({
    setupKey: new FormControl('', { nonNullable: true }),
    username: new FormControl('owner', { nonNullable: true }),
    ownerPassword: new FormControl('', { nonNullable: true }),
    ownerPasswordAgain: new FormControl('', { nonNullable: true }),
    backupUsername: new FormControl('backup', { nonNullable: true }),
    backupPassword: new FormControl('', { nonNullable: true }),
    backupPasswordAgain: new FormControl('', { nonNullable: true }),
    passphrase: new FormControl('', { nonNullable: true }),
    passphraseAgain: new FormControl('', { nonNullable: true }),
    mongod: new FormControl('', { nonNullable: true }),
    lan: new FormControl(false, { nonNullable: true }),
    catalogue: new FormControl(true, { nonNullable: true }),
  });

  protected readonly mediaMessage = signal('');
  protected readonly installing = signal(false);
  protected readonly message = signal('');
  protected readonly log = signal<string[]>([]);

  /** Which laboratory the key typed is for — null while there is nothing to look up. */
  protected readonly identified = signal<Identified | null>(null);
  protected readonly identifying = signal(false);
  /** "Laboratory: Al-Noor (alnoor) — server for the laboratory's network", or why the key names none. */
  protected readonly keyLine = computed(() => {
    const found = this.identified();
    if (!found) return '';
    const words = (key: string, values?: Record<string, unknown>) => this.transloco.translate(`lis.setup.install.${key}`, values);
    if (!found.ok) return words(`keyFailed.${KEY_REFUSALS.has(found.reason) ? found.reason : 'invalid'}`);
    const lab = found.laboratory;
    const name = (this.transloco.getActiveLang() === 'en' ? lab.name?.en : lab.name?.ar) || lab.code;
    const line = words('setupKeyLab', { name, code: lab.code });
    return found.edition ? `${line} — ${words(`editions.${found.edition}`)}` : line;
  });

  protected readonly media = computed(() => this.state.installInfo()?.media ?? null);
  /** Media that carries MongoDB asks nothing about it. */
  protected readonly askMongod = computed(() => !this.media()?.mongodb);
  protected readonly mongods = computed(() => this.state.installInfo()?.mongods ?? []);

  constructor() {
    effect(() => this.form.controls.lan.setValue(this.forNetwork()));
    // The first MongoDB found is offered, as the old window's list did.
    effect(() => {
      const first = this.mongods()[0]?.binary;
      if (first && !this.form.controls.mongod.value) this.form.controls.mongod.setValue(first);
    });
    // The key, looked up as it is typed — after a pause, and only the latest.
    this.form.controls.setupKey.valueChanges
      .pipe(
        map((text) => text.trim()),
        debounceTime(IDENTIFY_AFTER_MS),
        distinctUntilChanged(),
        switchMap((text) => {
          this.identifying.set(!!text);
          return text ? from(this.state.bridge.identify(text)) : of(null);
        }),
        takeUntilDestroyed(),
      )
      .subscribe((found) => {
        this.identifying.set(false);
        this.identified.set(found);
        // The licence says which edition: a server for the network serves it.
        if (found?.ok && found.edition) this.form.controls.lan.setValue(found.edition === 'offline-host');
      });
  }

  protected async chooseMedia(): Promise<void> {
    const result = await this.state.bridge.chooseMedia();
    const words = (key: string, values?: Record<string, unknown>) => this.transloco.translate(`lis.setup.install.${key}`, values);
    if (result.ok) {
      this.mediaMessage.set(
        words(result.signed ? 'mediaReady' : 'mediaUnsigned', { version: result.version }) +
          (result.mongodb ? ` ${words('mediaMongo', { version: result.mongodb })}` : '') +
          (result.winsw ? '' : ` ${words('mediaNoWinsw')}`),
      );
    } else if (result.reason !== 'cancelled') {
      const known = result.reason === 'no-bundle' || result.reason === 'refused' ? result.reason : 'refused';
      this.mediaMessage.set(words(`mediaFailed.${known}`, { why: result.detail ?? result.reason }));
    }
    await this.state.refreshInstallInfo();
  }

  /** Installs; Windows asks for administrator rights. The installer's own lines show meanwhile. */
  protected async install(): Promise<void> {
    for (const name of PROBLEM_FIELDS) this.form.controls[name].setErrors(null);
    this.installing.set(true);
    this.message.set(this.transloco.translate('lis.setup.install.installing'));
    const timer = setInterval(() => void this.state.bridge.installLog().then((lines) => this.log.set(lines)), LOG_POLL_MS);
    try {
      const result = await this.state.bridge.installServer(this.form.getRawValue() satisfies InstallInput);
      if (result.ok) {
        // The installer has them; nothing here keeps them.
        this.form.patchValue({ ownerPassword: '', ownerPasswordAgain: '', backupPassword: '', backupPasswordAgain: '', passphrase: '', passphraseAgain: '' });
        const installed = this.transloco.translate('lis.setup.install.installed', { version: result.version });
        this.message.set(result.activation ? `${installed} ${this.activationWords(result.activation)}` : installed);
        this.state.adopt(result.settings);
        await this.state.refreshInstallInfo();
        await this.state.pollServer();
        return;
      }
      const words: string[] = [];
      for (const name of Object.keys(result.problems ?? {})) {
        const field = PROBLEM_FIELDS.find((f) => f === name);
        const text = this.transloco.translate(`lis.setup.install.problems.${field ?? 'other'}`);
        words.push(text);
        if (field) {
          this.form.controls[field].setErrors({ server: text });
          this.form.controls[field].markAsTouched();
        }
      }
      if (result.reason === 'key') {
        const why = this.transloco.translate(`lis.setup.install.keyFailed.${KEY_REFUSALS.has(result.keyReason ?? '') ? result.keyReason : 'invalid'}`);
        this.form.controls.setupKey.setErrors({ server: why });
        this.form.controls.setupKey.markAsTouched();
        this.message.set(why);
        return;
      }
      const reason = FAILURES.has(result.reason) ? result.reason : 'failed';
      const why = this.transloco.translate(`lis.setup.install.failed.${reason}`, { why: result.message ?? result.reason });
      this.message.set([why, ...words].filter(Boolean).join(' · '));
    } finally {
      clearInterval(timer);
      this.installing.set(false);
    }
  }

  /** Online activation's outcome, in words: licensed — or why not, and the way by hand. */
  private activationWords(outcome: ActivationOutcome): string {
    if (outcome.ok) return this.transloco.translate('lis.setup.install.activated');
    const reason = ACTIVATION_REASONS.has(outcome.reason) ? outcome.reason : 'other';
    return this.transloco.translate('lis.setup.install.activationFailed', {
      why: this.transloco.translate(`lis.setup.install.activationReasons.${reason}`, { why: outcome.message ?? outcome.reason }),
    });
  }
}
