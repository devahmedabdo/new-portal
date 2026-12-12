import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Card } from '@space/ui';

import { SpaceLinkDesktop, SpaceLinkStatus } from '../../core/desktop/desktop';
import { ThisPcState } from './this-pc.state';

/** How the tunnel stands, as one line of the page: the dot's colour and the key that words it. */
interface LinkLine {
  tone: 'success' | 'warning' | 'error' | 'muted';
  key: string;
  params?: Record<string, unknown>;
}

/** The relay's and the server's reasons this page words; any other is shown as it came. */
const REFUSALS = ['not-included', 'expired', 'licence', 'clock', 'no-licence'];
/** `branch`: a branch server (D40) — it reaches its main through the main's Space Link, and never opens one of its own. */
const OFF_REASONS = ['switched-off', 'not-included', 'damaged', 'moved', 'no-lab-build', 'branch'];

/**
 * This PC → Space Link (D38), on the server PC: the laboratory reached from a
 * phone, a branch or home at `https://<code>.link.spacea.dev`, through the
 * platform's relay — no fixed IP, nothing set on the router.
 *
 * Switching it on or off and linking or removing a device each need Windows'
 * administrator rights; the shell asks in its own dialog first. A link code is
 * shown in the shell's dialog, never handed to this page. What the tunnel is
 * doing comes from the server's own report (`serverStatus().link`), which the
 * page reads every ten seconds — a switch takes effect within one of those.
 */
@Component({
  selector: 'app-this-pc-space-link',
  imports: [TranslocoDirective, Alert, Btn, Card, DatePipe],
  templateUrl: './space-link-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SpaceLinkTab {
  protected readonly state = inject(ThisPcState);
  private readonly transloco = inject(TranslocoService);
  /** The tab exists only where the shell can do this (`canSpaceLink`). */
  private readonly bridge = this.state.bridge as SpaceLinkDesktop;

  /** Undefined from a server before 1.1.19: it reports no `link`. */
  protected readonly link = computed<SpaceLinkStatus | null | undefined>(() => {
    const server = this.state.server();
    return server ? server.link : null;
  });
  protected readonly devices = computed(() => this.link()?.devices ?? []);
  protected readonly working = signal(false);
  protected readonly message = signal('');
  protected readonly copied = signal(false);

  protected readonly line = computed<LinkLine | null>(() => {
    const link = this.link();
    if (!link) return null;
    switch (link.state) {
      case 'connected':
        return { tone: 'success', key: 'lis.thisPc.link.state.connected' };
      case 'connecting':
        return { tone: 'warning', key: 'lis.thisPc.link.state.connecting' };
      case 'unreachable':
        return { tone: 'warning', key: 'lis.thisPc.link.state.unreachable', params: { why: link.reason ?? '' } };
      case 'refused':
        return REFUSALS.includes(link.reason ?? '')
          ? { tone: 'error', key: `lis.thisPc.link.refused.${link.reason}` }
          : { tone: 'error', key: 'lis.thisPc.link.refused.other', params: { why: link.reason ?? '' } };
      default:
        return { tone: 'muted', key: `lis.thisPc.link.off.${OFF_REASONS.includes(link.reason ?? '') ? link.reason : 'switched-off'}` };
    }
  });

  /** Switched on, but not connected for a reason someone must fix: the tab's badge says so. */
  protected readonly trouble = computed(() => {
    const link = this.link();
    return !!link?.enabled && (link.state === 'refused' || link.state === 'unreachable');
  });

  protected async setOn(on: boolean): Promise<void> {
    await this.run(async () => {
      const result = await this.bridge.switchSpaceLink(on);
      this.message.set(result.ok ? this.transloco.translate(on ? 'lis.thisPc.link.switchedOn' : 'lis.thisPc.link.switchedOff') : this.refusal(result.reason, result.message));
      await this.state.pollServer();
    });
  }

  /** A one-time code for a device: Windows asks for rights, then the shell shows the code with the address. */
  protected async linkDevice(): Promise<void> {
    await this.run(async () => {
      const result = await this.bridge.spaceLinkAdmin('pair');
      this.message.set(result.ok ? this.transloco.translate('lis.thisPc.link.codeShown') : this.refusal(result.reason, result.message));
    });
  }

  protected async remove(id: string): Promise<void> {
    await this.run(async () => {
      const result = await this.bridge.spaceLinkAdmin('revoke', id);
      this.message.set(result.ok ? this.transloco.translate('lis.thisPc.link.removed') : this.refusal(result.reason, result.message));
      await this.state.pollServer();
    });
  }

  protected async copyAddress(address: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(address);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      // No clipboard here: the address is on the screen to copy by hand.
    }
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
    const known = ['cancelled', 'no-server', 'update-server', 'link-off'].includes(reason) ? reason : 'failed';
    return this.transloco.translate(`lis.thisPc.link.failed.${known}`, { why: why || reason });
  }
}
