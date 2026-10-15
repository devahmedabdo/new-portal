import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ModalService } from '@space/ui-modal';
import { Alert, Badge, Btn, ToastService } from '@space/ui';

import { ObjectId } from '../../../core/models/admin.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { TenantsApi } from '../data-access/tenants.api';
import { IssuedLicence, LicencesOverview, OfflineLicence } from '../data-access/tenants.models';
import { IssueLicenceData, IssueLicenceModal } from './issue-licence-modal';

/** Saves `text` as a file named `fileName` — the licence the operator hands to the laboratory. */
export function saveTextFile(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * An offline laboratory's licences, issued here (the admin API signs them):
 * the ones issued so far — each can be saved again — and, for a reservation,
 * *Issue a licence* from the activation request its server made. Nothing here
 * reaches the laboratory: the operator hands the file over, and its server
 * verifies it with the keys built into it.
 *
 * Hidden without `licences:view` (the request answers 403) and for a customer
 * that never ran on its own server.
 */
@Component({
  selector: 'app-tenant-licence-panel',
  templateUrl: './tenant-licence-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, HasPermDirective, Alert, Badge, Btn, DatePipe],
})
export class TenantLicencePanel implements OnInit {
  readonly tenantId = input.required<ObjectId>();
  readonly code = input<string>('');

  protected readonly PERM = PERM;
  private readonly api = inject(TenantsApi);
  private readonly modals = inject(ModalService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly overview = signal<LicencesOverview | null>(null);
  protected readonly visible = computed(() => {
    const o = this.overview();
    return !!o && (o.offline || o.licences.length > 0);
  });
  /** Why a licence cannot be issued right now; null when it can. */
  protected readonly blocked = computed(() => this.overview()?.signer.problem ?? null);
  protected readonly testKey = computed(() => {
    const s = this.overview()?.signer;
    return !!s && s.configured && !s.trusted && !s.problem;
  });

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.api
      .licences(this.tenantId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (overview) => this.overview.set(overview),
        // 403 without licences:view: the panel stays hidden.
        error: () => this.overview.set(null),
      });
  }

  protected issue(): void {
    const overview = this.overview();
    if (!overview) return;
    const ref = this.modals.open(
      IssueLicenceModal,
      { data: { tenantId: this.tenantId(), code: this.code(), defaults: overview.defaults } satisfies IssueLicenceData },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((issued) => {
      const result = issued as IssuedLicence | undefined;
      if (!result?.file) return;
      saveTextFile(result.fileName, result.file);
      this.load();
    });
  }

  protected download(licence: OfflineLicence): void {
    this.api
      .licenceFile(this.tenantId(), licence._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ file, fileName }) => {
        saveTextFile(fileName, file);
        this.toaster.show({ icon: 'circle-check', message: this.transloco.translate('portal.tenants.licence.saved'), type: 'success' });
      });
  }

  /** `a1b2c3d4…` — enough to tell two servers apart at a glance. */
  protected short(fingerprint: string): string {
    return `${fingerprint.slice(0, 8)}…`;
  }

  protected ended(licence: OfflineLicence): boolean {
    return !!licence.expiresAt && Date.parse(licence.expiresAt) < Date.now();
  }
}
