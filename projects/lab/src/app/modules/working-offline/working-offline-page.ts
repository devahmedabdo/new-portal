import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { Alert, Badge, Btn, Card, Loading } from '@space/ui';
import { firstValueFrom } from 'rxjs';

import { BranchCopiesApi, BranchCopyRow, CopyConflict, differingFields } from '../../core/copy/branch-copy';
import { DesktopService, canKeepCopy } from '../../core/desktop/desktop';
import { PERM } from '../../core/permissions/perm-keys';
import { CopyThisPc } from './copy-this-pc';

/** The collections a conflict can be in — the day's work — each named in `lis.copy.collections.*`. */
const NAMED = ['patients', 'doctors', 'visits', 'visit_items', 'results', 'invoices', 'payments', 'expenses', 'critical_value_alerts'];

/**
 * `/working-offline` — the laboratory's branch copies (D37, lab API
 * `copy/cloud`, FRONTEND.md there): the PCs that keep a copy to work on when
 * the internet is cut, how each follows the laboratory, and — after an
 * outage — the rows changed both online and on a branch's copy, the two
 * versions side by side, the online one in force until a person chooses.
 *
 * In the desktop app it also offers keeping a copy on THIS PC (`CopyThisPc`).
 *
 * At `/branch-servers` (route data `branchServers`) the same page is an
 * OFFLINE laboratory's MAIN server's (D40): the same `/branch-copies` lists its
 * branches' own servers, which sync with it through its Space Link, and the
 * conflicts — a row changed on both sides, or (`kind: 'own'`) one a branch
 * changed while it worked on its own — worded for a main and its branches.
 */
@Component({
  selector: 'app-working-offline-page',
  imports: [TranslocoDirective, DatePipe, LocalizedPipe, Alert, Badge, Btn, Card, Loading, CopyThisPc],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4" data-working-offline>
        <p class="text-sm text-ink-secondary">{{ t(k('page.intro')) }}</p>

        @if (onDesktop && !branchServers) {
          <app-copy-this-pc (registered)="load()" />
        }

        @if (loading()) {
          <sa-loading classes="h-[20dvh]" />
        } @else if (failed()) {
          <sa-alert color="error" data-copies-failed>
            <div class="flex flex-wrap items-center gap-3">
              <span>{{ t('lis.copy.page.failed') }}</span>
              <sa-btn icon="reload" (clicked)="load()">{{ t('lis.copy.page.retry') }}</sa-btn>
            </div>
          </sa-alert>
        } @else {
          <!-- What an outage left changed on both sides: first, because someone must choose. -->
          <sa-card [title]="t(k('conflicts.title'))" [description]="t(k('conflicts.hint'))">
            <div class="grid gap-3" data-copy-conflicts>
              @for (c of conflicts(); track c._id) {
                <div class="grid gap-3 rounded-2xl border border-warning-300 bg-panel p-4 dark:border-warning-700" data-copy-conflict [attr.data-collection]="c.collection">
                  <div class="flex flex-wrap items-center gap-2">
                    <sa-badge color="warning">{{ collectionName(c.collection) }}</sa-badge>
                    <strong class="text-ink">{{ label(c) }}</strong>
                    <span class="text-sm text-ink-secondary">{{ t('lis.copy.conflicts.from', { copy: c.copyName, at: (c.at | date: 'short') }) }}</span>
                    @if (c.kind === 'own') {
                      <sa-badge color="neutral" data-copy-conflict-own>{{ t('lis.branchServer.conflicts.own') }}</sa-badge>
                    }
                  </div>
                  @if (c.kind === 'own') {
                    <span class="text-sm" data-copy-conflict-own-hint>{{ t('lis.branchServer.conflicts.ownHint') }}</span>
                  }
                  @if (!c.branch) {
                    <span class="text-sm" data-copy-conflict-deleted>{{ t(k('conflicts.deletedThere')) }}</span>
                  } @else if (!c.cloud) {
                    <span class="text-sm" data-copy-conflict-gone>{{ t(k('conflicts.goneOnline')) }}</span>
                  }
                  @if (fields(c).length) {
                    <div class="overflow-x-auto">
                      <table class="w-full min-w-[32rem] text-sm">
                        <thead class="text-xs text-ink-secondary">
                          <tr>
                            <th class="px-3 py-2 text-start font-medium">{{ t('lis.copy.conflicts.field') }}</th>
                            <th class="px-3 py-2 text-start font-medium">{{ t(k('conflicts.online')) }}</th>
                            <th class="px-3 py-2 text-start font-medium">{{ t('lis.copy.conflicts.branch') }}</th>
                          </tr>
                        </thead>
                        <tbody class="divide-y divide-edge">
                          @for (field of fields(c); track field) {
                            <tr data-copy-conflict-field>
                              <td class="px-3 py-2 font-mono text-xs" dir="ltr">{{ field }}</td>
                              <td class="px-3 py-2">{{ show(c.cloud?.[field]) }}</td>
                              <td class="px-3 py-2">{{ show(c.branch?.[field]) }}</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  }
                  @if (canUpdate) {
                    <div class="flex flex-wrap gap-2">
                      <sa-btn icon="cloud-download" [loading]="working() === c._id" (clicked)="resolve(c, 'cloud')" data-copy-keep-online>{{ t(k('conflicts.keepOnline')) }}</sa-btn>
                      <sa-btn variant="primary" icon="cloud-upload" [loading]="working() === c._id" (clicked)="resolve(c, 'branch')" data-copy-take-branch>{{ t(k('conflicts.takeBranch')) }}</sa-btn>
                    </div>
                  }
                </div>
              } @empty {
                <span class="text-sm text-ink-secondary" data-copy-no-conflicts>{{ t('lis.copy.conflicts.none') }}</span>
              }
            </div>
          </sa-card>

          <sa-card [title]="t(k('copies.title'))" [description]="t(k('copies.hint'))">
            <div class="grid gap-3" data-copy-list>
              @if (copies().length) {
                <div class="overflow-x-auto">
                  <table class="w-full min-w-[40rem] text-sm">
                    <thead class="text-xs text-ink-secondary">
                      <tr>
                        <th class="px-3 py-2 text-start font-medium">{{ t('lis.copy.copies.name') }}</th>
                        <th class="px-3 py-2 text-start font-medium">{{ t('lis.copy.copies.branch') }}</th>
                        <th class="px-3 py-2 text-start font-medium">{{ t('lis.copy.copies.state') }}</th>
                        <th class="px-3 py-2 text-start font-medium">{{ t('lis.copy.copies.lastSeen') }}</th>
                        <th class="px-3 py-2 text-start font-medium">{{ t('lis.copy.copies.pending') }}</th>
                        <th class="px-3 py-2 text-start font-medium">{{ t('lis.copy.copies.version') }}</th>
                        <th class="px-3 py-2"></th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-edge">
                      @for (copy of copies(); track copy._id) {
                        <tr data-copy-row [class.opacity-60]="!!copy.revokedAt">
                          <td class="px-3 py-2 font-medium">{{ copy.name }}</td>
                          <td class="px-3 py-2" data-copy-branch>{{ copy.branch ? (copy.branch.name | localized) : '—' }}</td>
                          <td class="px-3 py-2">
                            @if (copy.revokedAt) {
                              <sa-badge color="neutral" [attr.data-reason]="copy.revokeReason">{{ t(copy.revokeReason === 'replaced' ? 'lis.copy.copies.replaced' : 'lis.copy.copies.removed') }}</sa-badge>
                            } @else if (copy.mode) {
                              <sa-badge [color]="copy.mode === 'local' ? 'warning' : copy.mode === 'following' || copy.mode === 'syncing' ? 'success' : 'neutral'">{{ t(k('phases.' + copy.mode)) }}</sa-badge>
                            } @else {
                              <span class="text-ink-secondary">{{ t('lis.copy.copies.notYet') }}</span>
                            }
                          </td>
                          <td class="px-3 py-2">{{ copy.lastSeenAt ? (copy.lastSeenAt | date: 'short') : t('lis.copy.copies.never') }}</td>
                          <td class="px-3 py-2">{{ copy.pending ?? '—' }}</td>
                          <td class="px-3 py-2"><bdi dir="ltr">{{ copy.version ?? '—' }}</bdi></td>
                          <td class="px-3 py-2 text-end">
                            @if (canDelete && !copy.revokedAt) {
                              <sa-btn icon="unlink" color="error" [loading]="working() === copy._id" (clicked)="revoke(copy)" data-copy-revoke>
                                {{ confirming() === copy._id ? t('lis.copy.copies.confirmRemove') : t('lis.copy.copies.remove') }}
                              </sa-btn>
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <span class="text-sm text-ink-secondary" data-copy-none>{{ t(branchServers ? 'lis.branchServer.copies.none' : onDesktop ? 'lis.copy.copies.noneHere' : 'lis.copy.copies.none') }}</span>
              }
            </div>
          </sa-card>
        }
      </div>
    </ng-container>
  `,
})
export class WorkingOfflinePage {
  private readonly api = inject(BranchCopiesApi);
  private readonly transloco = inject(TranslocoService);
  private readonly permissions = inject(PermissionsService);
  protected readonly onDesktop = canKeepCopy(inject(DesktopService).bridge);
  /** An offline laboratory's main server, at `/branch-servers` (D40): its branches' own servers. */
  protected readonly branchServers = inject(ActivatedRoute).snapshot.data['branchServers'] === true;
  protected readonly canUpdate = this.permissions.has(PERM.branchCopiesUpdate);
  protected readonly canDelete = this.permissions.has(PERM.branchCopiesDelete);

  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  protected readonly copies = signal<BranchCopyRow[]>([]);
  protected readonly conflicts = signal<CopyConflict[]>([]);
  protected readonly working = signal<string | null>(null);
  protected readonly confirming = signal<string | null>(null);

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    this.failed.set(false);
    try {
      const [list, conflicts] = await Promise.all([firstValueFrom(this.api.list()), firstValueFrom(this.api.conflicts('open'))]);
      this.copies.set(list.copies);
      this.conflicts.set(conflicts);
    } catch {
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  /** A key of the page's words: the copies' (D37), or a main server's for its branch servers (D40). */
  protected k(key: string): string {
    return `${this.branchServers ? 'lis.branchServer' : 'lis.copy'}.${key}`;
  }

  protected fields(conflict: CopyConflict): string[] {
    return differingFields(conflict.cloud, conflict.branch);
  }

  protected collectionName(collection: string): string {
    return NAMED.includes(collection) ? this.transloco.translate(`lis.copy.collections.${collection}`) : collection;
  }

  /** What a person recognises the row by: a name, a code, else its id. */
  protected label(conflict: CopyConflict): string {
    const row = conflict.branch ?? conflict.cloud ?? {};
    const name = row['name'];
    const text = typeof name === 'string' ? name : name && typeof name === 'object' ? String((name as Record<string, unknown>)['ar'] ?? (name as Record<string, unknown>)['en'] ?? '') : '';
    const code = typeof row['code'] === 'string' ? (row['code'] as string) : '';
    return [code, text].filter(Boolean).join(' — ') || conflict.id;
  }

  /** A value as a person reads it: dates and ids from Extended JSON, the rest as text. */
  protected show(value: unknown): string {
    if (value === null || value === undefined || value === '') return '—';
    if (typeof value !== 'object') return String(value);
    const v = value as Record<string, unknown>;
    if (typeof v['$date'] === 'string') return new Date(v['$date']).toLocaleString();
    if (typeof v['$oid'] === 'string') return v['$oid'];
    const text = JSON.stringify(value);
    return text.length > 140 ? `${text.slice(0, 140)}…` : text;
  }

  protected async resolve(conflict: CopyConflict, take: 'branch' | 'cloud'): Promise<void> {
    this.working.set(conflict._id);
    try {
      await firstValueFrom(this.api.resolve(conflict._id, take));
      this.conflicts.update((rows) => rows.filter((row) => row._id !== conflict._id));
    } catch {
      // The interceptor has said why.
    } finally {
      this.working.set(null);
    }
  }

  /** Twice: the first press asks, the second removes. */
  protected async revoke(copy: BranchCopyRow): Promise<void> {
    if (this.confirming() !== copy._id) {
      this.confirming.set(copy._id);
      return;
    }
    this.confirming.set(null);
    this.working.set(copy._id);
    try {
      const removed = await firstValueFrom(this.api.revoke(copy._id));
      this.copies.update((rows) => rows.map((row) => (row._id === copy._id ? removed : row)));
    } catch {
      // The interceptor has said why.
    } finally {
      this.working.set(null);
    }
  }
}
