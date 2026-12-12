import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Badge, Btn, SaControl, Selection } from '@space/ui';

import { BranchServerView, MainBranch } from '../../core/copy/branch-server';
import { BranchBridge, BranchOnPc } from '../../core/desktop/desktop';

/** How often the panel looks at the server: a person is waiting on a step here. */
const LOOK_EVERY_MS = 3000;

/** Refusals worded in `lis.branchServer.reasons.*`; anything else is "other: why". */
const REASONS = new Set([
  'link-code',
  'device-limit',
  'too-many-attempts',
  'unreachable',
  'not-linked',
  'sign-in',
  'licence',
  'branches',
  'branch',
  'branch-required',
  'other-laboratory',
  'refused',
  'not-branch',
  'removed',
  'used',
  'revoked',
  'unknown',
  'not-answering',
  'not-a-branch',
  'other-installation',
  'other-machine',
  'missing',
  'expired',
]);

type Action = 'activate' | 'link' | 'sign-in' | 'register' | 'sync';

export type BranchStep = 'licence' | 'link' | 'register' | 'sync' | 'working';

/** The first step a branch server still needs, from its own account — `working` once it holds the laboratory. */
export function branchStep(v: BranchServerView): BranchStep {
  if (v.licence.state !== 'valid') return 'licence';
  if (v.link.through && (!v.link.linked || v.error?.reason === 'not-linked')) return 'link';
  if (!v.branch) return 'register';
  if (!v.firstSyncedAt) return 'sync';
  return 'working';
}

const STEPS: Exclude<BranchStep, 'working'>[] = ['licence', 'link', 'register', 'sync'];

/**
 * The BRANCH SERVER on this PC (D40), step by step, through the shell's
 * bridge — in the settings window after installing it, and on *This PC →
 * Branch*:
 *
 *   1. its own licence (`offline-branch`), from the branch's activation key;
 *   2. linked with the MAIN's Space Link, with a one-time code from the main's
 *      *This PC → Space Link* — as a phone links;
 *   3. registered there as one of the main's branches, with an account of the
 *      main's (used once, never kept);
 *   4. the first sync: the whole laboratory taken once.
 *
 * Then how it syncs, and a round now. Each step is offered only while it is
 * the one missing; the server's own `GET /branch`, every three seconds, says
 * which.
 */
@Component({
  selector: 'app-branch-server-panel',
  imports: [DatePipe, TranslocoDirective, ReactiveFormsModule, Alert, Badge, Btn, SaControl, Selection],
  templateUrl: './branch-server-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BranchServerPanel implements OnInit {
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  readonly bridge = input.required<BranchBridge>();
  /** The branch's activation key, when it is known here (just installed with it): step 1 starts with it typed. */
  readonly key = input('');
  /** Each look at the server — the setup opens the laboratory once it holds it. */
  readonly looked = output<BranchOnPc>();

  protected readonly steps = STEPS;
  protected readonly pc = signal<BranchOnPc | null>(null);
  protected readonly view = computed(() => this.pc()?.view ?? null);
  protected readonly step = computed<BranchStep | null>(() => {
    const view = this.view();
    return view ? branchStep(view) : null;
  });
  protected readonly snapshotPercent = computed(() => {
    const snapshot = this.view()?.snapshot;
    return snapshot && snapshot.total > 0 ? Math.round((snapshot.done * 100) / snapshot.total) : 0;
  });

  protected readonly keyForm = new FormGroup({ key: new FormControl('', { nonNullable: true }) });
  protected readonly linkForm = new FormGroup({ code: new FormControl('', { nonNullable: true }) });
  protected readonly accountForm = new FormGroup({
    username: new FormControl('owner', { nonNullable: true }),
    password: new FormControl('', { nonNullable: true }),
  });
  protected readonly branchForm = new FormGroup({ branch: new FormControl('', { nonNullable: true }) });
  /** The main's branches, once its account signed in — null before. */
  protected readonly branches = signal<MainBranch[] | null>(null);

  protected readonly busy = signal<Action | null>(null);
  protected readonly message = signal<{ text: string; tone: 'success' | 'error' } | null>(null);

  ngOnInit(): void {
    if (this.key()) this.keyForm.controls.key.setValue(this.key());
    void this.look();
    const timer = setInterval(() => void this.look(), LOOK_EVERY_MS);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  protected stepState(step: BranchStep): 'done' | 'current' | 'later' {
    const current = this.step();
    if (!current) return 'later';
    const at = current === 'working' ? STEPS.length : STEPS.indexOf(current as (typeof STEPS)[number]);
    const index = STEPS.indexOf(step as (typeof STEPS)[number]);
    return index < at ? 'done' : index === at ? 'current' : 'later';
  }

  protected branchName(branch: MainBranch): string {
    const name = branch.name;
    if (typeof name === 'string') return name || branch.code;
    return (this.transloco.getActiveLang() === 'en' ? name.en || name.ar : name.ar || name.en) || branch.code;
  }

  /** Step 1: the branch's own licence, from its activation key (the platform signs it). */
  protected async activate(): Promise<void> {
    const key = this.keyForm.controls.key.value.trim();
    if (!key) return;
    await this.run('activate', async () => {
      const outcome = await this.bridge().activateBranch(key);
      if (outcome.ok) {
        this.keyForm.reset();
        return null;
      }
      return this.reasonText(outcome.reason, outcome.message);
    });
  }

  /** Step 2: a code from the main's This PC → Space Link. */
  protected async link(): Promise<void> {
    const code = this.linkForm.controls.code.value.trim();
    if (!code) return;
    await this.run('link', async () => {
      const answer = await this.bridge().linkBranch(code);
      this.linkForm.reset();
      return answer.ok ? null : this.reasonText(answer.reason, answer.message);
    });
  }

  /** Step 3a: an account of the main's lists its branches. */
  protected async signIn(): Promise<void> {
    const { username, password } = this.accountForm.getRawValue();
    await this.run('sign-in', async () => {
      const answer = await this.bridge().mainBranches({ username, password });
      if (!answer.ok) return this.reasonText(answer.reason, answer.message);
      this.branches.set(answer.body);
      if (answer.body.length === 1) this.branchForm.controls.branch.setValue(answer.body[0]._id);
      return null;
    }, false);
  }

  /** Step 3b: registered as the branch chosen — the account once more, then forgotten. */
  protected async register(): Promise<void> {
    const branch = this.branchForm.controls.branch.value;
    if (!branch) return;
    const { username, password } = this.accountForm.getRawValue();
    await this.run('register', async () => {
      const answer = await this.bridge().registerBranch({ username, password, branch });
      if (!answer.ok) return this.reasonText(answer.reason, answer.message);
      this.accountForm.controls.password.setValue('');
      this.branches.set(null);
      return null;
    });
  }

  protected async syncNow(): Promise<void> {
    await this.run('sync', async () => {
      const answer = await this.bridge().syncBranch();
      return answer.ok ? null : this.reasonText(answer.reason, answer.message);
    });
  }

  private async look(): Promise<void> {
    try {
      const pc = await this.bridge().branchStatus();
      this.pc.set(pc);
      this.looked.emit(pc);
    } catch {
      // The next look tries again.
    }
  }

  /** One action at a time; its refusal in words, or "done" — and the server looked at again. */
  private async run(which: Action, act: () => Promise<string | null>, sayDone = true): Promise<void> {
    this.busy.set(which);
    this.message.set(null);
    try {
      const refused = await act();
      if (refused) this.message.set({ text: refused, tone: 'error' });
      else if (sayDone) this.message.set({ text: this.transloco.translate('lis.branchServer.panel.done'), tone: 'success' });
      await this.look();
    } catch (error) {
      this.message.set({ text: this.reasonText('other', (error as Error)?.message), tone: 'error' });
    } finally {
      this.busy.set(null);
    }
  }

  private reasonText(reason: string, message?: string): string {
    const known = REASONS.has(reason) ? reason : 'other';
    return this.transloco.translate(`lis.branchServer.reasons.${known}`, { why: message || reason });
  }
}
