import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { Alert, Btn, Card, Option, SaControl, Select } from '@space/ui';
import { firstValueFrom } from 'rxjs';

import { CurrentBranchService } from '../../core/branch/current-branch.service';
import { BranchCopiesApi } from '../../core/copy/branch-copy';
import { CopyDesktop, CopyStatusOnPc, DesktopService, canKeepCopy, canPairCopy } from '../../core/desktop/desktop';
import { CopyBranchPcs } from './copy-branch-pcs';
import { PERM } from '../../core/permissions/perm-keys';
import { FeaturesService } from '../../core/system/features.service';

/** What the shell or the cloud may say when keeping a copy, each worded in `lis.copy.pc.failed.*`. */
/** Pairing with the copy's PC: the LAN pairing's own reasons (`lis.thisPc.settings.pairFailed.*`), then the copy's (`lis.copy.pc.pairFailed.*`). */
const PAIR_REASONS = ['wrong-code', 'no-code', 'host-not-proved', 'device-limit', 'too-many-attempts', 'https-required', 'cancelled', 'unreachable'];
const COPY_PAIR_REASONS = ['not-a-copy', 'other-laboratory', 'on-copy', 'not-online', 'installed', 'server-here'];

const INSTALL_REASONS = ['branch-required', 'branch', 'cancelled', 'not-online', 'installed', 'server-here', 'no-media', 'light-media', 'refused', 'failed', 'invalid', 'server-down', 'signature', 'other-laboratory', 'offline'];

/**
 * The branch copy on THIS PC (D37), in the desktop app: whether it holds one,
 * how it follows the laboratory, and — on an online laboratory's PC without
 * one — keeping one: the shell installs the server as a copy (its own dialog,
 * then Windows), and the page registers it with the copy's own signed request
 * (`POST /branch-copies`). From then on it takes the laboratory whole and
 * follows every change. Shown on *This PC* and on *Working without internet*.
 *
 * ONE copy per branch: a laboratory with branches names the branch the copy
 * carries (this PC's own branch to begin with), and registering it replaces
 * that branch's earlier copy — which sends what it still holds, then stops.
 *
 * Step 3: on the copy's PC it also opens the copy to the branch's other PCs
 * and pairs them (`CopyBranchPcs`); on another PC of the branch it pairs this
 * PC with the copy's, so the window moves there when the cloud is gone.
 */
@Component({
  selector: 'app-copy-this-pc',
  imports: [TranslocoDirective, FormsModule, DatePipe, Alert, Btn, Card, SaControl, Select, Option, CopyBranchPcs],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <sa-card [title]="t('lis.copy.pc.title')" [description]="t('lis.copy.pc.hint')">
        <div class="grid gap-4" data-copy-this-pc>
          @if (!pc()) {
            <span class="text-sm text-ink-secondary">{{ t('lis.copy.pc.reading') }}</span>
          } @else if (pc()!.otherServer) {
            <sa-alert color="neutral" data-copy-other-server>{{ t('lis.copy.pc.otherServer') }}</sa-alert>
          } @else if (pc()!.profile !== 'online') {
            <sa-alert color="neutral" data-copy-not-online>{{ t('lis.copy.pc.notOnline') }}</sa-alert>
          } @else if (pc()!.paired; as p) {
            <!-- Step 3: another PC of the branch, paired with the copy's PC — moved there when the cloud is gone. -->
            <sa-alert color="primary" data-copy-paired>
              <div class="grid gap-1">
                <span>{{ t('lis.copy.pc.paired') }} <bdi class="font-mono text-xs" dir="ltr">{{ p.url }}</bdi></span>
                <span class="text-sm">{{ t('lis.copy.pc.pairedHint') }}</span>
              </div>
            </sa-alert>
            <div class="text-sm" data-copy-paired-state>
              @if (pc()!.copy; as c) {
                <span class="text-ink-secondary">{{ t('lis.copy.pc.state') }}:</span>
                <strong class="ms-1">{{ t('lis.copy.phases.' + c.phase) }}</strong>
                <span class="ms-3 text-ink-secondary">{{ t('lis.copy.pc.lastInStep') }}:</span>
                <span class="ms-1">{{ c.syncedAt ? (c.syncedAt | date: 'short') : t('lis.copy.pc.notYet') }}</span>
              } @else {
                <span class="text-warning-600 dark:text-warning-400" data-copy-paired-down>{{ t('lis.copy.pc.pairedDown') }}</span>
              }
            </div>
            @if (canPair) {
              <div>
                <sa-btn icon="unlink" [loading]="working()" (clicked)="unpair()" data-copy-unpair>
                  {{ confirmingUnpair() ? t('lis.copy.pc.confirmUnpair') : t('lis.copy.pc.unpair') }}
                </sa-btn>
              </div>
            }
          } @else if (!pc()!.installed) {
            <!-- None yet: what it is, and keeping one. -->
            <ul class="grid list-disc gap-1 ps-5 text-sm text-ink-secondary" data-copy-what>
              <li>{{ t('lis.copy.pc.what.one') }}</li>
              <li>{{ t('lis.copy.pc.what.two') }}</li>
              <li>{{ t('lis.copy.pc.what.three') }}</li>
            </ul>
            @if (canCreate) {
              <div class="grid gap-3 sm:max-w-md">
                @if (hasBranches()) {
                  <div class="grid gap-1" data-copy-branch>
                    <sa-select #branches api="branches" [auto_fetch]="true" [required]="true" [can_clear]="false" [label]="t('lis.copy.pc.branch')" [ngModel]="branch()" (ngModelChange)="branch.set($event)">
                      @for (option of branches.data(); track option._id) {
                        <sa-option [value]="option._id" [label]="option.label"></sa-option>
                      }
                    </sa-select>
                    <span class="text-xs text-ink-secondary">{{ t('lis.copy.pc.branchHint') }}</span>
                  </div>
                }
                <sa-control [label]="t('lis.copy.pc.name')" [placeholder]="t('lis.copy.pc.namePlaceholder')" [ngModel]="name()" (ngModelChange)="name.set($event)" [maxLength]="80" />
                <div>
                  <sa-btn variant="primary" icon="cloud-download" [loading]="working()" (clicked)="keep()" data-copy-keep>{{ t('lis.copy.pc.keep') }}</sa-btn>
                </div>
              </div>
            } @else {
              <span class="text-sm text-ink-secondary">{{ t('lis.copy.pc.ownerOnly') }}</span>
            }
            @if (canPair) {
              <!-- Step 3: or this PC is not the one that keeps the copy — pair it with the one that does. -->
              <div class="grid gap-3 border-t border-edge pt-4 sm:max-w-md" data-copy-pair-form>
                <h3 class="text-sm font-semibold">{{ t('lis.copy.pc.pairTitle') }}</h3>
                <p class="text-sm text-ink-secondary">{{ t('lis.copy.pc.pairHint') }}</p>
                <sa-control [label]="t('lis.copy.pc.pairUrl')" placeholder="https://192.168.1.20:8443" [ngModel]="pairUrl()" (ngModelChange)="pairUrl.set($event)" data-copy-pair-url />
                <sa-control [label]="t('lis.copy.pc.pairCode')" [ngModel]="pairCode()" (ngModelChange)="pairCode.set($event)" data-copy-pair-code-input />
                <div>
                  <sa-btn icon="link" [loading]="working()" (clicked)="pairWithCopy()" data-copy-pair>{{ t('lis.copy.pc.pair') }}</sa-btn>
                </div>
              </div>
            }
          } @else if (pc()!.copy; as c) {
            <!-- Installed: how it stands. -->
            @if (notRegistered()) {
              <sa-alert color="warning" data-copy-unregistered>
                <div class="flex flex-wrap items-center justify-between gap-3">
                  <span>{{ t('lis.copy.pc.unregistered') }}</span>
                  @if (canCreate) {
                    @if (hasBranches()) {
                      <sa-select #branchesAgain api="branches" [auto_fetch]="true" [required]="true" [can_clear]="false" class="min-w-52" [label]="t('lis.copy.pc.branch')" [ngModel]="branch()" (ngModelChange)="branch.set($event)" data-copy-branch>
                        @for (option of branchesAgain.data(); track option._id) {
                          <sa-option [value]="option._id" [label]="option.label"></sa-option>
                        }
                      </sa-select>
                    }
                    <sa-btn variant="primary" icon="link" [loading]="working()" (clicked)="register()" data-copy-register>{{ t('lis.copy.pc.register') }}</sa-btn>
                  }
                </div>
              </sa-alert>
            } @else if (c.error) {
              <sa-alert color="error" data-copy-error>{{ t('lis.copy.pc.error', { why: c.error.message }) }}</sa-alert>
            }
            <div class="grid gap-2 text-sm sm:grid-cols-2" data-copy-state [attr.data-phase]="c.phase">
              <div>
                <span class="text-ink-secondary">{{ t('lis.copy.pc.state') }}:</span>
                <strong class="ms-1">{{ t('lis.copy.phases.' + c.phase) }}</strong>
              </div>
              <div>
                <span class="text-ink-secondary">{{ t('lis.copy.pc.lastInStep') }}:</span>
                <span class="ms-1">{{ c.syncedAt ? (c.syncedAt | date: 'short') : t('lis.copy.pc.notYet') }}</span>
              </div>
              @if (c.snapshot; as s) {
                <div class="sm:col-span-2" data-copy-taking>{{ t('lis.copy.pc.taking', { done: s.done, total: s.total, rows: s.rows }) }}</div>
              }
              @if (c.removed; as gone) {
                <div class="sm:col-span-2 font-medium text-warning-600 dark:text-warning-400" data-copy-removed [attr.data-reason]="gone.reason">
                  {{ t('lis.copy.pc.removed.' + gone.reason) }}
                </div>
              } @else if (c.lease; as lease) {
                <div class="sm:col-span-2" data-copy-lease [attr.data-state]="lease.state">
                  <span class="text-ink-secondary">{{ t('lis.copy.pc.leaseUntil') }}:</span>
                  <span class="ms-1">{{ lease.until ? (lease.until | date: 'medium') : t('lis.copy.pc.leaseNone') }}</span>
                  <span class="block text-xs text-ink-secondary">{{ t('lis.copy.pc.leaseHint') }}</span>
                </div>
              }
              @if (c.phase === 'local') {
                <div>
                  <span class="text-ink-secondary">{{ t('lis.copy.pc.pending') }}:</span>
                  <strong class="ms-1">{{ c.pending }}</strong>
                </div>
              }
              <div class="sm:col-span-2">
                <span class="text-ink-secondary">{{ t('lis.copy.pc.blocks') }}:</span>
                <span class="ms-1">
                  @for (kind of kinds; track kind; let last = $last) {
                    {{ t('lis.copy.kinds.' + kind) }} {{ c.blocks[kind] ?? 0 }}@if (!last) {<span> · </span>}
                  }
                </span>
              </div>
            </div>
            <div class="flex flex-wrap gap-2">
              <sa-btn icon="reload" [loading]="working()" (clicked)="syncNow()" data-copy-sync>{{ t('lis.copy.pc.syncNow') }}</sa-btn>
            </div>
            <!-- Step 3: the branch's other PCs reach this copy when the cloud is gone. -->
            <app-copy-branch-pcs />
          } @else {
            <sa-alert color="warning" data-copy-down>{{ t('lis.copy.pc.serverDown') }}</sa-alert>
          }

          @if (log().length) {
            <pre class="max-h-40 overflow-auto rounded-md bg-panel-secondary p-2 text-xs" dir="ltr" data-copy-log>{{ log().join('\n') }}</pre>
          }
          @if (message()) {
            <sa-alert [color]="failed() ? 'error' : 'success'" data-copy-message>{{ message() }}</sa-alert>
          }
        </div>
      </sa-card>
    </ng-container>
  `,
})
export class CopyThisPc {
  private readonly api = inject(BranchCopiesApi);
  private readonly features = inject(FeaturesService);
  private readonly transloco = inject(TranslocoService);
  /** Shown only where the shell keeps copies (`canKeepCopy`). */
  private readonly bridge = inject(DesktopService).bridge as CopyDesktop;
  protected readonly canCreate = inject(PermissionsService).has(PERM.branchCopiesCreate);
  protected readonly kinds = ['patients', 'visits', 'invoices', 'expenses'];

  /** The copies list redraws after a copy is registered. */
  readonly registered = output<void>();

  protected readonly pc = signal<CopyStatusOnPc | null>(null);
  protected readonly working = signal(false);
  protected readonly message = signal('');
  protected readonly failed = signal(false);
  protected readonly log = signal<string[]>([]);
  protected readonly name = signal('');
  /** The branch the copy carries: this PC's own to begin with, else the laboratory's only one. */
  protected readonly branch = signal<string | null>(null);
  /** Whether the laboratory has branches — then a copy names one (one per branch). */
  protected readonly hasBranches = computed(() => (this.features.init()?.branches?.length ?? 0) > 0);
  private readonly here = inject(CurrentBranchService);
  /** Pairing with the copy's PC (step 3): its address and the code it showed. */
  protected readonly canPair = canPairCopy(this.bridge);
  protected readonly pairUrl = signal('');
  protected readonly pairCode = signal('');
  protected readonly confirmingUnpair = signal(false);

  /** Installed, but the cloud does not know it yet: it says so on every round. */
  protected readonly notRegistered = computed(() => {
    const copy = this.pc()?.copy;
    return !!copy && copy.phase === 'new' && copy.error?.reason === 'unknown';
  });

  constructor() {
    const branches = this.features.init()?.branches ?? [];
    this.branch.set(this.here.id() ?? (branches.length === 1 ? String(branches[0]._id) : null));
    if (!canKeepCopy(this.bridge)) return;
    void this.read();
    const timer = setInterval(() => void this.read(), 5000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  private async read(): Promise<void> {
    try {
      this.pc.set(await this.bridge.copyStatus());
    } catch {
      // The shell refused: the page is not where it should be; nothing to show.
    }
  }

  /** Installs the server as this laboratory's copy, then registers it. */
  protected async keep(): Promise<void> {
    const tenant = this.features.init()?.tenant;
    if (!tenant) return;
    // Asked before anything is installed: the cloud refuses a copy of no branch where there are branches.
    if (this.hasBranches() && !this.branch()) return this.fail('branch-required');
    await this.run(async () => {
      const follow = setInterval(() => void this.bridge.copyInstallLog().then((lines) => this.log.set(lines ?? [])), 1500);
      try {
        const name = typeof tenant.name === 'string' ? { ar: tenant.name, en: tenant.name } : { ar: tenant.name?.ar ?? '', en: tenant.name?.en ?? '' };
        const installed = await this.bridge.installCopy({ id: tenant._id, code: tenant.code, name });
        if (!installed.ok) return this.fail(installed.reason, installed.message);
      } finally {
        clearInterval(follow);
      }
      await this.doRegister();
    });
  }

  protected async register(): Promise<void> {
    if (this.hasBranches() && !this.branch()) return this.fail('branch-required');
    await this.run(() => this.doRegister());
  }

  private async doRegister(): Promise<void> {
    const asked = await this.bridge.copyRequest();
    if (!asked.ok) return this.fail(asked.reason, asked.message);
    let kept;
    try {
      kept = await firstValueFrom(this.api.register(asked.request, this.name().trim() || undefined, (this.hasBranches() && this.branch()) || undefined));
    } catch (error) {
      // A 422 names its reason by field: `errors.copy` — `branch-required`, or a `branch` that is not the laboratory's.
      const said = (error as { errors?: Record<string, string[] | string> }).errors?.['copy'];
      const reason = Array.isArray(said) ? said[0] : said;
      return this.fail(reason === 'branch-required' || reason === 'branch' ? reason : 'refused', (error as Error).message);
    }
    this.log.set([]);
    const replaced = (kept?.replaced ?? []).map((copy) => copy.name).join('، ');
    this.message.set(this.transloco.translate(replaced ? 'lis.copy.pc.keptReplacing' : 'lis.copy.pc.kept', { names: replaced }));
    this.registered.emit();
    void this.bridge.syncCopy();
    await this.read();
  }

  /** This PC paired with the branch's copy PC: the shell pairs, then checks it is a copy of THIS laboratory. */
  protected async pairWithCopy(): Promise<void> {
    if (!canPairCopy(this.bridge)) return;
    const bridge = this.bridge;
    const laboratory = this.features.init()?.tenant?.code ?? '';
    await this.run(async () => {
      const result = await bridge.pairCopy(this.pairUrl().trim(), this.pairCode().trim(), laboratory);
      if (!result.ok) {
        const reason = result.reason ?? 'unreachable';
        this.failed.set(true);
        this.message.set(
          COPY_PAIR_REASONS.includes(reason)
            ? this.transloco.translate(`lis.copy.pc.pairFailed.${reason}`)
            : this.transloco.translate(`lis.thisPc.settings.pairFailed.${PAIR_REASONS.includes(reason) ? reason : 'unreachable'}`, { why: result.message ?? reason }),
        );
        return;
      }
      this.pairCode.set('');
      this.message.set(this.transloco.translate('lis.copy.pc.pairedNow'));
      await this.read();
    });
  }

  /** Twice: the first press asks, the second unpairs. */
  protected async unpair(): Promise<void> {
    if (!canPairCopy(this.bridge)) return;
    if (!this.confirmingUnpair()) {
      this.confirmingUnpair.set(true);
      return;
    }
    this.confirmingUnpair.set(false);
    const bridge = this.bridge;
    await this.run(async () => {
      const result = await bridge.unpairCopy();
      if (!result.ok) return this.fail(result.reason === 'on-copy' ? 'failed' : result.reason, result.reason === 'on-copy' ? this.transloco.translate('lis.copy.pc.pairFailed.on-copy') : result.message);
      await this.read();
    });
  }

  protected async syncNow(): Promise<void> {
    await this.run(async () => {
      await this.bridge.syncCopy();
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
    const known = INSTALL_REASONS.includes(reason) ? reason : 'failed';
    this.failed.set(true);
    this.message.set(this.transloco.translate(`lis.copy.pc.failed.${known}`, { why: why || reason }));
  }
}
