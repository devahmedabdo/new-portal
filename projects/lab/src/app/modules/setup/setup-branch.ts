import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Card, Selection } from '@space/ui';

import { BranchOnPc, canBranch } from '../../core/desktop/desktop';
import { PrintService } from '../../core/print/print.service';
import { BranchServerPanel } from '../../shared/branch-server/branch-server-panel';
import { SetupState } from './setup.state';

/**
 * A BRANCH SERVER on this PC (D40), in the settings window: right after it is
 * installed, its RECOVERY PASSPHRASE — the one thing its installation made, it
 * opens this server's own backups — shown this once, to print or keep; then its
 * steps (`BranchServerPanel`): its licence, linked with the main's Space Link,
 * registered as one of the main's branches, and the first sync. The laboratory
 * opens once the server holds it (nobody can sign in before: its users are the
 * main's) — and, after an installation, once the sheet was kept.
 *
 * Also shown by itself, without a sheet, when the window opens on a branch
 * server that does not hold the laboratory yet.
 */
@Component({
  selector: 'app-setup-branch',
  imports: [TranslocoDirective, ReactiveFormsModule, Alert, Btn, Card, Selection, BranchServerPanel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <sa-card [title]="t('lis.setup.branch.title', { name: labName() })" [description]="t('lis.setup.branch.hint')" data-setup-branch>
        <div class="grid gap-4">
          @if (finished(); as done) {
            <!-- What is printed: this block alone (PrintService clones it). -->
            <div #sheetBlock class="grid gap-3 rounded-lg border-2 border-dashed border-edge p-4" data-recovery-sheet>
              <h2 class="text-lg font-bold">{{ t('lis.setup.branch.sheet.title') }}</h2>
              <p class="text-sm">{{ t('lis.setup.branch.sheet.intro') }}</p>
              <dl class="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
                <dt class="text-ink-secondary">{{ t('lis.setup.done.sheet.laboratory') }}</dt>
                <dd>{{ labName() }} (<bdi>{{ done.recovery.laboratory.code }}</bdi>)</dd>
                <dt class="text-ink-secondary">{{ t('lis.setup.done.sheet.passphrase') }}</dt>
                <dd class="font-mono text-base font-semibold" data-passphrase><bdi>{{ done.recovery.passphrase }}</bdi></dd>
              </dl>
              <p class="text-sm font-medium">{{ t('lis.setup.done.sheet.passphraseNote') }}</p>
              <p class="text-ink-secondary text-xs">{{ t('lis.setup.done.sheet.date', { date: today }) }}</p>
            </div>
            <div class="flex flex-wrap items-center gap-4">
              <sa-btn icon="print" (clicked)="printSheet()" data-print>{{ t('lis.setup.done.print') }}</sa-btn>
              <sa-selection type="checkbox" [formControl]="kept" data-kept>{{ t('lis.setup.done.kept') }}</sa-selection>
            </div>
          }

          @if (bridge) {
            <app-branch-server-panel [bridge]="bridge" [key]="finished()?.key ?? ''" (looked)="pc.set($event)" />
          } @else {
            <sa-alert color="warning">{{ t('lis.setup.branch.oldShell') }}</sa-alert>
          }

          <div class="flex flex-wrap items-center gap-3">
            <sa-btn variant="primary" icon="home" [disabled]="!canOpen()" (clicked)="openLab()" data-open-lab>{{ t('lis.setup.openLab') }}</sa-btn>
            @if (!holding()) {
              <span class="text-ink-secondary text-sm">{{ t('lis.setup.branch.openAfter') }}</span>
            }
          </div>
        </div>
      </sa-card>
    </ng-container>
  `,
})
export class SetupBranch {
  private readonly state = inject(SetupState);
  private readonly transloco = inject(TranslocoService);
  private readonly print = inject(PrintService);
  private readonly sheetBlock = viewChild<ElementRef<HTMLElement>>('sheetBlock');

  protected readonly bridge = canBranch(this.state.bridge) ? this.state.bridge : null;
  protected readonly finished = this.state.branchFinished;
  protected readonly pc = signal<BranchOnPc | null>(this.state.branch());
  protected readonly holding = computed(() => !!this.pc()?.view?.firstSyncedAt);
  protected readonly labName = computed(() => {
    const lab = this.finished()?.recovery.laboratory;
    if (lab) return (this.transloco.getActiveLang() === 'en' ? lab.name.en : lab.name.ar) || lab.code;
    const here = this.pc()?.laboratory;
    return here?.name || here?.code || '';
  });
  protected readonly today = new Date().toLocaleDateString('en-CA');

  protected readonly kept = new FormControl(false, { nonNullable: true });
  private readonly keptNow = toSignal(this.kept.valueChanges, { initialValue: false });
  /** The server holds the laboratory — and the sheet, when there is one, was kept. */
  protected readonly canOpen = computed(() => this.holding() && (!this.finished() || this.keptNow()));

  /** The system's print dialog, which also saves as PDF; printing counts as keeping it. */
  protected printSheet(): void {
    const block = this.sheetBlock()?.nativeElement;
    const done = this.finished();
    if (!block || !done) return;
    this.print.printElement(block, { title: `${this.transloco.translate('lis.setup.branch.sheet.title')} — ${done.recovery.laboratory.code}` });
    this.kept.setValue(true);
  }

  protected openLab(): void {
    if (!this.canOpen()) return;
    void this.state.bridge.openLab();
  }
}
