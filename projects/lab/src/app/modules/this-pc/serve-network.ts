import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn } from '@space/ui';

import { canServeNetwork } from '../../core/desktop/desktop';
import { ThisPcState } from './this-pc.state';

/**
 * On a server installed for THIS PC only: how it becomes the laboratory's
 * network server, so other PCs can pair with it — a laboratory that started
 * with one PC and adds another. Shown on the server tab, and on the Paired PCs
 * tab in place of pairing, while the server's gateway is off.
 *
 * Under a licence for one PC it says what to ask the supplier for (nothing
 * here could help: the server would let no PC pair). Under a licence for the
 * network it offers the switch: the shell asks, then Windows, and the
 * installed server does it (admin.js `lan`) — the gateway on, its port open on
 * private networks, the service restarted. Nothing else changes.
 */
@Component({
  selector: 'app-this-pc-serve-network',
  imports: [TranslocoDirective, Alert, Btn],
  template: `
    <ng-container *transloco="let t">
      @if (offOnThisServer()) {
        <div class="grid gap-3" data-serve-network>
          @if (licensedForNetwork()) {
            <sa-alert color="primary">{{ t('lis.thisPc.serveNetwork.onePc') }}</sa-alert>
            @if (canSwitch) {
              <div class="flex flex-wrap items-center gap-3">
                <sa-btn variant="primary" icon="link" [loading]="working()" (clicked)="serve()" data-serve-network-button>{{ t('lis.thisPc.serveNetwork.button') }}</sa-btn>
              </div>
            } @else {
              <p class="text-ink-secondary text-sm">{{ t('lis.thisPc.serveNetwork.oldShell') }}</p>
            }
          } @else {
            <sa-alert color="warning" data-serve-network-licence>{{ t('lis.thisPc.serveNetwork.licenceOnePc') }}</sa-alert>
          }
        </div>
      }
      @if (message()) {
        <p class="text-sm" data-serve-network-message>{{ message() }}</p>
      }
    </ng-container>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ServeNetwork {
  protected readonly state = inject(ThisPcState);
  private readonly transloco = inject(TranslocoService);

  protected readonly canSwitch = canServeNetwork(this.state.bridge);
  protected readonly working = signal(false);
  protected readonly message = signal('');

  /** The server reports its gateway off: it serves this PC only. */
  protected readonly offOnThisServer = computed(() => this.state.server()?.gateway?.enabled === false);
  protected readonly licensedForNetwork = computed(() => {
    const license = this.state.server()?.license;
    return license?.edition === 'offline-host' && (license.state === 'valid' || license.state === 'grace');
  });

  protected async serve(): Promise<void> {
    const bridge = this.state.bridge;
    if (!canServeNetwork(bridge)) return;
    this.working.set(true);
    this.message.set('');
    try {
      const result = await bridge.serveNetwork();
      if (result.ok) {
        this.state.adopt(result.settings);
        await this.state.pollServer();
        this.message.set(this.transloco.translate('lis.thisPc.serveNetwork.done'));
        return;
      }
      if (result.reason === 'cancelled') return;
      const known = result.reason === 'licence' || result.reason === 'update-server' ? result.reason : 'failed';
      this.message.set(this.transloco.translate(`lis.thisPc.serveNetwork.refused.${known}`, { why: result.message || result.reason || '' }));
    } finally {
      this.working.set(false);
    }
  }
}
