import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Card, SaControl, Selection } from '@space/ui';

import { InstallInput } from '../../core/desktop/desktop';
import { SetupState } from './setup.state';

const LOG_POLL_MS = 1500;

/** The fields the installer refuses by name, as `lis.setup.install.problems.*` words them. */
const PROBLEM_FIELDS = ['setupKey', 'username', 'ownerPassword', 'ownerPasswordAgain', 'backupUsername', 'backupPassword', 'backupPasswordAgain', 'passphrase', 'passphraseAgain', 'mongod'] as const;
/** Why an installation did not happen, as `lis.setup.install.failed.*` words them; anything else is "failed: why". */
const FAILURES = new Set(['installed', 'no-media', 'no-winsw', 'invalid', 'cancelled', 'refused']);

/** The laboratory a setup key names — read as it is typed, only to show it. */
export function readSetupKey(text: string): { code: string; name?: { ar?: string; en?: string } } | null {
  try {
    const base64 = text.trim().replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const lab = JSON.parse(new TextDecoder().decode(bytes));
    return lab && typeof lab.code === 'string' ? lab : null;
  } catch {
    return null;
  }
}

/**
 * Installing the laboratory server on this PC, from the installation media:
 * the media checked as it is chosen (its signature — every file again before
 * anything runs), the setup key from the supplier, the laboratory's owner and a
 * backup administrator, the recovery passphrase that opens the backups, and —
 * only when the media carries none — the MongoDB to use. Windows asks for
 * administrator rights; the installer's own lines show while it runs.
 *
 * The passwords and the passphrase leave the form only for the installer, and
 * are cleared once it has them.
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

  private readonly setupKeyText = toSignal(this.form.controls.setupKey.valueChanges, { initialValue: '' });
  /** "Laboratory: Al-Noor (alnoor)", as the key is typed. */
  protected readonly setupKeyLab = computed(() => {
    const lab = readSetupKey(this.setupKeyText());
    if (!lab) return '';
    const name = (this.transloco.getActiveLang() === 'en' ? lab.name?.en : lab.name?.ar) || lab.code;
    return this.transloco.translate('lis.setup.install.setupKeyLab', { name, code: lab.code });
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
        this.message.set(this.transloco.translate('lis.setup.install.installed', { version: result.version }));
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
      const reason = FAILURES.has(result.reason) ? result.reason : 'failed';
      const why = this.transloco.translate(`lis.setup.install.failed.${reason}`, { why: result.message ?? result.reason });
      this.message.set([why, ...words].filter(Boolean).join(' · '));
    } finally {
      clearInterval(timer);
      this.installing.set(false);
    }
  }
}
