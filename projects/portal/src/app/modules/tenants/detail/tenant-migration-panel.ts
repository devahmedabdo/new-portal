import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { Alert, Badge, Btn, Option, SaControl, Select, ToastService } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/admin.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { TenantsApi } from '../data-access/tenants.api';
import { TenantMigration } from '../data-access/tenants.models';

const OPEN = new Set(['prepared', 'receiving', 'verified']);

/**
 * Moving an offline laboratory online, from the platform's side: the key its
 * server needs (issued here, shown ONCE), and how far its move has come. The
 * move itself is run by the laboratory on its own server; nothing here touches
 * its records.
 *
 * Shown for a reservation (`hosting: 'offline'`) and for any laboratory that
 * has ever been moved, so the record of the move stays visible.
 */
@Component({
  selector: 'app-tenant-migration-panel',
  templateUrl: './tenant-migration-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ReactiveFormsModule, HasPermDirective, Alert, Badge, Btn, Option, SaControl, Select, DatePipe],
})
export class TenantMigrationPanel implements OnInit {
  readonly tenantId = input.required<ObjectId>();
  /** The reservation's `hosting`: `offline` until the laboratory has moved. */
  readonly hosting = input<'offline' | undefined>();
  readonly code = input<string>('');
  readonly name = input<LocalizedText | null>(null);

  protected readonly PERM = PERM;
  private readonly api = inject(TenantsApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly migration = signal<TenantMigration | null>(null);
  protected readonly loaded = signal(false);
  protected readonly busy = signal(false);
  /** The key, in memory only until this panel is closed: it is never fetched again. */
  protected readonly key = signal<string | null>(null);
  protected readonly failure = signal<string | null>(null);

  protected readonly validDays = new FormControl<number>(7, { nonNullable: true });
  protected readonly apiUrl = new FormControl('', { nonNullable: true });
  protected readonly appUrl = new FormControl('', { nonNullable: true });

  protected readonly isOpen = computed(() => OPEN.has(this.migration()?.state ?? ''));
  protected readonly visible = computed(() => this.hosting() === 'offline' || !!this.migration());

  /**
   * What the laboratory's server is set up with — its reserved id, code and
   * name, as one string the desktop app's server setup takes (no secret in it):
   * base64url of `{ v: 1, id, code, name }`.
   */
  protected readonly setupKey = computed(() => {
    if (this.hosting() !== 'offline' || !this.code()) return null;
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, id: this.tenantId(), code: this.code(), name: this.name() }));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  });

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.api
      .migration(this.tenantId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ migration }) => {
          this.migration.set(migration);
          this.loaded.set(true);
        },
        error: () => this.loaded.set(true),
      });
  }

  protected async issue(): Promise<void> {
    if (this.isOpen()) {
      const ok = await this.confirm.ask({
        titleKey: 'portal.tenants.offline.reissueTitle',
        messageKey: 'portal.tenants.offline.reissueMessage',
        color: 'warning',
      });
      if (!ok) return;
    }
    this.busy.set(true);
    this.failure.set(null);
    this.api
      .prepareMigration(this.tenantId(), {
        validDays: this.validDays.value,
        ...(this.apiUrl.value.trim() ? { apiUrl: this.apiUrl.value.trim() } : {}),
        ...(this.appUrl.value.trim() ? { appUrl: this.appUrl.value.trim() } : {}),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ migration, key }) => {
          this.busy.set(false);
          this.migration.set(migration);
          this.key.set(key);
        },
        error: (error: { message?: string }) => {
          this.busy.set(false);
          this.failure.set(error?.message ?? null);
        },
      });
  }

  protected async cancel(): Promise<void> {
    const ok = await this.confirm.ask({
      titleKey: 'portal.tenants.offline.cancelTitle',
      messageKey: 'portal.tenants.offline.cancelMessage',
      color: 'error',
    });
    if (!ok) return;
    this.busy.set(true);
    this.api
      .cancelMigration(this.tenantId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ migration }) => {
          this.busy.set(false);
          this.migration.set(migration);
          this.key.set(null);
        },
        error: () => this.busy.set(false),
      });
  }

  protected async copy(text: string | null = this.key()): Promise<void> {
    const key = text;
    if (!key) return;
    try {
      await navigator.clipboard.writeText(key);
      this.toaster.show({ icon: 'circle-check', message: this.transloco.translate('portal.tenants.offline.copied'), type: 'success' });
    } catch {
      // No clipboard (an insecure LAN address): the key is selectable in the box.
    }
  }
}
