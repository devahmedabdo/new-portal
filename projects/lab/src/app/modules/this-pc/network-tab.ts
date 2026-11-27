import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Btn, Card } from '@space/ui';

import { ServeNetwork } from './serve-network';
import { ThisPcState } from './this-pc.state';

/**
 * On the laboratory's LAN host: the addresses the network reaches it at, its
 * certificate's fingerprint (what a new PC checks), the PCs paired with it, and
 * pairing another. Pairing and removing need Windows' administrator rights; a
 * new pairing code is shown in the shell's own dialog, never handed to this page.
 */
@Component({
  selector: 'app-this-pc-network',
  imports: [TranslocoDirective, Btn, Card, DatePipe, ServeNetwork],
  templateUrl: './network-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NetworkTab {
  protected readonly state = inject(ThisPcState);
  private readonly transloco = inject(TranslocoService);

  protected readonly gateway = computed(() => this.state.server()?.gateway ?? null);
  protected readonly devices = computed(() => this.gateway()?.devices ?? []);
  protected readonly working = signal(false);
  protected readonly message = signal('');

  /** A one-time code for a new PC: Windows asks for rights, then the shell shows the code. */
  protected async pairNew(): Promise<void> {
    await this.run(async () => {
      const result = await this.state.bridge.hostAdmin('pair');
      this.message.set(result.ok ? this.transloco.translate('lis.thisPc.network.codeShown') : this.refusal(result.reason, result.message));
    });
  }

  protected async remove(id: string): Promise<void> {
    await this.run(async () => {
      const result = await this.state.bridge.hostAdmin('revoke', id);
      this.message.set(result.ok ? '' : this.refusal(result.reason, result.message));
      await this.state.pollServer();
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.working.set(true);
    this.message.set('');
    try {
      await action();
    } finally {
      this.working.set(false);
    }
  }

  private refusal(reason = 'failed', why = ''): string {
    const known = reason === 'cancelled' || reason === 'no-server' ? reason : 'failed';
    return this.transloco.translate(`lis.thisPc.network.failed.${known}`, { why: why || reason });
  }
}
