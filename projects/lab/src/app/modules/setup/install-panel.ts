import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Card, SaControl, Selection } from '@space/ui';
import { debounceTime, distinctUntilChanged, from, map, of, switchMap } from 'rxjs';

import { Identified, InstallInput } from '../../core/desktop/desktop';
import { SetupState } from './setup.state';

const LOG_POLL_MS = 1500;
/** How long typing pauses before the key is looked up — online, for an activation key. */
const IDENTIFY_AFTER_MS = 600;

/** The fields the installer refuses by name, as `lis.setup.install.problems.*` words them. */
const PROBLEM_FIELDS = ['setupKey', 'username', 'ownerPassword', 'ownerPasswordAgain', 'mongod'] as const;
/** Why an installation did not happen, as `lis.setup.install.failed.*` words them; anything else is "failed: why". */
const FAILURES = new Set(['installed', 'no-media', 'no-winsw', 'invalid', 'cancelled', 'refused', 'light-media']);
/** Why a key names no laboratory, as `lis.setup.install.keyFailed.*` words them. */
const KEY_REFUSALS =new Set(['unknown', 'revoked', 'used', 'moved', 'unreachable', 'invalid']);

/**
 * Activating a laboratory on this PC: the key, then the owner's account, then
 * one button — the server installed (Windows asks for administrator rights)
 * and licensed online. Everything else is decided for the person (D24): the
 * server is the one the app carries, the key's licence says whether it serves
 * the laboratory's network, the standard catalogue comes with it, and the
 * backup administrator and the recovery passphrase are made by the installer
 * and shown once, after (`SetupDone`).
 *
 * The key is an ACTIVATION key from the supplier (`SLK-…`, looked up online
 * as it is typed), or a setup key, for a laboratory with no internet (its
 * licence then installed by hand). A copy that carries no server — a
 * developer's — asks for the installation media first, and for a MongoDB when
 * the media carries none.
 *
 * The owner's password leaves the form only for the installer (and, for online
 * activation, this PC's own server), and is cleared after.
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

  /** The laboratory's other PCs will reach it on the network — when the key does not say (a setup key). */
  readonly forNetwork = input(false);

  protected readonly form = new FormGroup({
    setupKey: new FormControl('', { nonNullable: true }),
    username: new FormControl('owner', { nonNullable: true }),
    ownerPassword: new FormControl('', { nonNullable: true }),
    ownerPasswordAgain: new FormControl('', { nonNullable: true }),
    mongod: new FormControl('', { nonNullable: true }),
    lan: new FormControl(false, { nonNullable: true }),
  });

  protected readonly mediaMessage = signal('');
  protected readonly installing = signal(false);
  protected readonly message = signal('');
  protected readonly log = signal<string[]>([]);
  protected readonly lastLine = computed(() => this.log().at(-1) ?? '');

  /** Which laboratory the key typed is for — null while there is nothing to look up. */
  protected readonly identified = signal<Identified | null>(null);
  protected readonly identifying = signal(false);
  /** An activation key: licensed online once installed. A setup key is licensed by hand. */
  protected readonly activating = computed(() => {
    const found = this.identified();
    return !!found?.ok && !found.offline;
  });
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

  /** Installs, and activates online for an activation key; Windows asks for administrator rights. */
  protected async install(): Promise<void> {
    for (const name of PROBLEM_FIELDS) this.form.controls[name].setErrors(null);
    const key = this.activating() ? this.form.controls.setupKey.value.trim() : null;
    this.installing.set(true);
    this.log.set([]);
    this.message.set(this.transloco.translate('lis.setup.install.installing'));
    const timer = setInterval(() => void this.state.bridge.installLog().then((lines) => this.log.set(lines)), LOG_POLL_MS);
    try {
      const result = await this.state.bridge.installServer(this.form.getRawValue() satisfies InstallInput);
      if (result.ok) {
        // The installer has it; nothing here keeps it.
        this.form.patchValue({ ownerPassword: '', ownerPasswordAgain: '' });
        this.message.set('');
        this.state.adopt(result.settings);
        this.state.finished.set({ version: result.version, recovery: result.recovery, key, activation: result.activation ?? null });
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
}
