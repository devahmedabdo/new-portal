import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { Alert, Btn } from '@space/ui';

import { DesktopService, ServerStatus, SpaceDesktop } from '../../core/desktop/desktop';
import { PERM } from '../../core/permissions/perm-keys';

/** What the shell may answer when the network is opened or a PC paired, each worded in `lis.copy.branch.failed.*`. */
const REASONS = ['cancelled', 'not-server', 'no-server', 'update-server', 'not-host', 'bad-device', 'failed'];

/**
 * On the PC holding the branch's copy (D37 step 3): the branch's OTHER PCs.
 * Once, the copy is opened to the branch's network (its gateway, the LAN
 * host's: HTTPS on 8443 with a certificate each PC pins, private networks
 * only — Windows asks); then each PC is paired with a one-time code shown in
 * the shell's own dialog. While the cloud answers they all work online as
 * before; when it does not, each moves to this copy by itself.
 */
@Component({
  selector: 'app-copy-branch-pcs',
  imports: [TranslocoDirective, DatePipe, Alert, Btn],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-3 border-t border-edge pt-4" data-copy-branch-pcs>
        <h3 class="text-sm font-semibold">{{ t('lis.copy.branch.title') }}</h3>
        @if (!gateway()?.enabled) {
          <p class="text-sm text-ink-secondary">{{ t('lis.copy.branch.hint') }}</p>
          @if (canManage) {
            <div>
              <sa-btn variant="primary" icon="network" [loading]="working()" (clicked)="serve()" data-copy-serve-network>{{ t('lis.copy.branch.serve') }}</sa-btn>
            </div>
          }
        } @else {
          <div class="grid gap-1 text-sm" data-copy-network-on>
            <span class="text-ink-secondary">{{ t('lis.copy.branch.howToPair') }}</span>
            <div class="flex flex-wrap gap-2">
              @for (address of gateway()?.addresses ?? []; track address) {
                <bdi class="rounded-md bg-panel-secondary px-2 py-1 font-mono text-xs" dir="ltr" data-copy-address>{{ address }}</bdi>
              }
            </div>
            @if (gateway()?.fingerprint) {
              <span class="text-xs text-ink-secondary">{{ t('lis.copy.branch.fingerprint') }}: <bdi class="font-mono" dir="ltr">{{ gateway()?.fingerprint }}</bdi></span>
            }
          </div>
          @if (canManage) {
            <div>
              <sa-btn variant="primary" icon="link" [loading]="working()" (clicked)="pair()" data-copy-pair-code>{{ t('lis.copy.branch.pairCode') }}</sa-btn>
            </div>
          }
          @if (devices().length) {
            <div class="overflow-x-auto">
              <table class="w-full min-w-[28rem] text-sm">
                <thead class="text-xs text-ink-secondary">
                  <tr>
                    <th class="px-3 py-2 text-start font-medium">{{ t('lis.copy.branch.pc') }}</th>
                    <th class="px-3 py-2 text-start font-medium">{{ t('lis.copy.branch.pairedAt') }}</th>
                    <th class="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-edge">
                  @for (device of devices(); track device.id) {
                    <tr data-copy-branch-pc>
                      <td class="px-3 py-2">{{ device.name }}</td>
                      <td class="px-3 py-2">{{ device.pairedAt | date: 'short' }}</td>
                      <td class="px-3 py-2 text-end">
                        @if (canManage) {
                          <sa-btn icon="unlink" color="error" [loading]="working()" (clicked)="remove(device.id)" data-copy-branch-remove>
                            {{ confirming() === device.id ? t('lis.copy.branch.confirmRemove') : t('lis.copy.branch.remove') }}
                          </sa-btn>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <span class="text-sm text-ink-secondary" data-copy-no-branch-pcs>{{ t('lis.copy.branch.none') }}</span>
          }
        }
        @if (message()) {
          <sa-alert [color]="failed() ? 'error' : 'success'" data-copy-branch-message>{{ message() }}</sa-alert>
        }
      </div>
    </ng-container>
  `,
})
export class CopyBranchPcs {
  private readonly bridge = inject(DesktopService).bridge as SpaceDesktop;
  private readonly transloco = inject(TranslocoService);
  /** Opening the network and pairing need Windows' rights too; the page offers them to whoever may keep a copy. */
  protected readonly canManage = inject(PermissionsService).has(PERM.branchCopiesCreate) && typeof this.bridge?.hostAdmin === 'function' && typeof this.bridge?.serveNetwork === 'function';

  private readonly status = signal<ServerStatus | null>(null);
  protected readonly gateway = computed(() => this.status()?.gateway ?? null);
  protected readonly devices = computed(() => this.gateway()?.devices ?? []);
  protected readonly working = signal(false);
  protected readonly message = signal('');
  protected readonly failed = signal(false);
  protected readonly confirming = signal<string | null>(null);

  constructor() {
    void this.read();
    const timer = setInterval(() => void this.read(), 10_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  private async read(): Promise<void> {
    try {
      this.status.set(await this.bridge.serverStatus());
    } catch {
      // The shell refused: nothing to show.
    }
  }

  /** The copy opened to the branch's network: the shell asks, then Windows; the copy restarts within a minute. */
  protected async serve(): Promise<void> {
    await this.run(async () => {
      const result = await this.bridge.serveNetwork!();
      if (!result.ok) return this.fail(result.reason, result.message);
      this.message.set(this.transloco.translate('lis.copy.branch.served'));
      await this.read();
    });
  }

  /** A one-time code, shown in the shell's own dialog — never handed to this page. */
  protected async pair(): Promise<void> {
    await this.run(async () => {
      const result = await this.bridge.hostAdmin('pair');
      if (!result.ok) return this.fail(result.reason, result.message);
      this.message.set(this.transloco.translate('lis.copy.branch.codeShown'));
    });
  }

  /** Twice: the first press asks, the second removes. */
  protected async remove(id: string): Promise<void> {
    if (this.confirming() !== id) {
      this.confirming.set(id);
      return;
    }
    this.confirming.set(null);
    await this.run(async () => {
      const result = await this.bridge.hostAdmin('revoke', id);
      if (!result.ok) return this.fail(result.reason, result.message);
      this.message.set(this.transloco.translate('lis.copy.branch.removed'));
      await this.read();
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.working.set(true);
    this.message.set('');
    this.failed.set(false);
    try {
      await action();
    } finally {
      this.working.set(false);
    }
  }

  private fail(reason = 'failed', why = ''): void {
    this.failed.set(true);
    this.message.set(this.transloco.translate(`lis.copy.branch.failed.${REASONS.includes(reason) ? reason : 'failed'}`, { why: why || reason }));
  }
}
