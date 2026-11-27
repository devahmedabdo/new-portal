import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Card, Kpi, SaControl } from '@space/ui';

import { AccountsOutcome } from '../../core/desktop/desktop';
import { ServeNetwork } from './serve-network';
import { ThisPcState } from './this-pc.state';

/**
 * The laboratory server on this PC (standalone, or the host of the network):
 * its own report — running, restarts, last backup, free disk — the way back in
 * when no administrator can sign in, and removing its program (the data stays).
 *
 * The administrators' actions need Windows' administrator rights, and a reset
 * asks first in the shell's own dialog. A temporary password is never handed to
 * this page: the shell shows it in its dialog, with Copy.
 */
@Component({
  selector: 'app-this-pc-server',
  imports: [TranslocoDirective, ReactiveFormsModule, Alert, Btn, Card, Kpi, SaControl, DatePipe, ServeNetwork],
  templateUrl: './server-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ServerTab {
  protected readonly state = inject(ThisPcState);
  private readonly transloco = inject(TranslocoService);

  protected readonly server = this.state.server;
  protected readonly username = new FormControl('', { nonNullable: true });
  protected readonly working = signal(false);
  protected readonly accountsMessage = signal('');
  protected readonly administrators = signal<NonNullable<AccountsOutcome['administrators']> | null>(null);
  protected readonly removing = signal(false);
  protected readonly removeMessage = signal('');

  protected readonly restarts = computed(() => {
    const server = this.server();
    return (server?.api?.restarts ?? 0) + (server?.mongo?.restarts ?? 0);
  });
  protected readonly lastBackup = computed(() => this.server()?.backup?.last ?? null);
  protected readonly diskFree = computed(() => {
    const free = this.server()?.disk?.freeBytes;
    return typeof free === 'number' ? `${(free / 1024 ** 3).toFixed(1)} GB` : '—';
  });

  /** List, a temporary password, or another administrator — Windows asks for administrator rights. */
  protected async accounts(action: 'list' | 'reset' | 'add'): Promise<void> {
    this.working.set(true);
    this.administrators.set(null);
    this.accountsMessage.set(this.transloco.translate('lis.thisPc.server.accountsWorking'));
    try {
      const result = await this.state.bridge.serverAccounts(action, this.username.value.trim());
      if (!result.ok) {
        const reason = result.reason ?? 'failed';
        this.accountsMessage.set(
          reason === 'cancelled' ? '' : this.transloco.translate(`lis.thisPc.server.accountsFailed.${KNOWN_ACCOUNT_REFUSALS.has(reason) ? reason : 'failed'}`, { why: result.message ?? reason }),
        );
        return;
      }
      if (action === 'list') {
        this.accountsMessage.set('');
        this.administrators.set(result.administrators ?? []);
        return;
      }
      const words = action === 'add' ? 'adminAdded' : 'passwordReset';
      const ended = action === 'reset' ? this.transloco.translate('lis.thisPc.server.sessionsEnded', { n: result.sessionsEnded ?? 0 }) : '';
      this.accountsMessage.set(`${this.transloco.translate(`lis.thisPc.server.${words}`, { user: result.username })}${ended ? ` ${ended}` : ''}`);
    } finally {
      this.working.set(false);
    }
  }

  /** Removes the server program; the shell asks first, then Windows asks for rights. The data stays. */
  protected async remove(): Promise<void> {
    this.removing.set(true);
    this.removeMessage.set(this.transloco.translate('lis.thisPc.server.removing'));
    try {
      const result = await this.state.bridge.removeServer();
      if (result.ok) this.removeMessage.set(this.transloco.translate('lis.thisPc.server.removed', { dir: result.dataKept ?? '' }));
      else if (result.reason === 'cancelled') this.removeMessage.set('');
      else if (result.reason === 'not-installed') this.removeMessage.set(this.transloco.translate('lis.thisPc.server.notInstalled'));
      else this.removeMessage.set(this.transloco.translate('lis.thisPc.server.removeFailed', { why: result.message ?? result.reason ?? '' }));
      await this.state.pollServer();
    } finally {
      this.removing.set(false);
    }
  }
}

/** Refusals worded in `lis.thisPc.server.accountsFailed.*`; anything else is "failed: why". */
const KNOWN_ACCOUNT_REFUSALS = new Set(['not-installed', 'bad-username', 'needs-update']);
