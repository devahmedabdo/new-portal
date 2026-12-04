import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { Alert, Badge, Btn, ToastService } from '@space/ui';

import { ObjectId } from '../../../core/models/admin.models';
import { CountryCode } from '../../../core/models/countries';
import { PERM } from '../../../core/permissions/perm-keys';
import { TenantsApi } from '../data-access/tenants.api';
import { ActivationKeyState, CreatedActivation, IssuedLicence, LicencesOverview, OfflineLicence, licenceLink } from '../data-access/tenants.models';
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
 * Or, instead, its ACTIVATION KEY (the "serial key"): the same terms, chosen
 * now, and a key `SLK-…` shown this once — the laboratory types it while
 * installing its server, and the desktop app activates it online. Reset lets
 * it license one more installation (a server PC replaced); Revoke ends it.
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
  /** Which country's packages the licence form offers. */
  readonly country = input<CountryCode | undefined>(undefined);

  protected readonly PERM = PERM;
  private readonly api = inject(TenantsApi);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly overview = signal<LicencesOverview | null>(null);
  /** The live activation key's state — never the key — or null. */
  protected readonly activation = signal<ActivationKeyState | null>(null);
  /** A key just made: shown this once, until the page is left. */
  protected readonly newKey = signal<string | null>(null);
  protected readonly keyBusy = signal(false);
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
    this.api
      .activation(this.tenantId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ activation }) => this.activation.set(activation),
        error: () => this.activation.set(null),
      });
  }

  protected issue(): void {
    const overview = this.overview();
    if (!overview) return;
    const ref = this.modals.open(
      IssueLicenceModal,
      { data: { tenantId: this.tenantId(), code: this.code(), country: this.country(), defaults: overview.defaults } satisfies IssueLicenceData },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((issued) => {
      const result = issued as IssuedLicence | undefined;
      if (!result?.file) return;
      saveTextFile(result.fileName, result.file);
      this.toaster.show({ icon: 'circle-check', message: this.transloco.translate('portal.tenants.licence.issued'), type: 'success' });
      this.load();
    });
  }

  /**
   * The customer's package just changed — and it runs on its own server, whose
   * features come from its LICENCE, not its package. Nothing changes there
   * until the licence does, which was easy to forget: the portal showed the new
   * package while the laboratory kept the old features. Asks, then opens the
   * new terms filled from the package.
   *
   * Reads the overview again first: its `defaults` are the package's, and the
   * package is the one just set. With no licence issued yet there is nothing to
   * re-issue, and nothing is asked.
   */
  offerPackageTerms(): void {
    this.api
      .licences(this.tenantId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (overview) => {
          this.overview.set(overview);
          if (!overview.licences.length || overview.signer.problem) return;
          void this.confirm
            .ask({
              titleKey: 'portal.tenants.licence.packageChangedTitle',
              messageKey: 'portal.tenants.licence.packageChangedMessage',
              confirmKey: 'portal.tenants.licence.packageChangedConfirm',
              color: 'warning',
              icon: 'circle-warning',
            })
            .then((ok) => {
              if (ok) this.reissue(true);
            });
        },
        error: () => undefined,
      });
  }

  /**
   * New terms for the server the newest licence went to — WhatsApp added, a
   * later end date — with no activation request. Nothing is handed over: the
   * laboratory's server takes it from the platform by itself (twice a day when
   * online) or at once with *Check for an update* on its Licence page; the
   * file stays in the list below for a laboratory that is never online.
   */
  protected reissue(takePackage = false): void {
    const overview = this.overview();
    const current = overview?.licences[0];
    if (!overview || !current) return;
    const ref = this.modals.open(
      IssueLicenceModal,
      {
        data: {
          tenantId: this.tenantId(),
          code: this.code(),
          country: this.country(),
          defaults: overview.defaults,
          mode: 'reissue',
          current,
          ...(takePackage ? { takePackage } : {}),
        } satisfies IssueLicenceData,
      },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((issued) => {
      if (!(issued as IssuedLicence | undefined)?.licence) return;
      this.toaster.show({ icon: 'circle-check', message: this.transloco.translate('portal.tenants.licence.reissued'), type: 'success' });
      this.load();
    });
  }

  /**
   * A new activation key on the terms chosen — shown this once. A live one is
   * replaced, so it asks first: the old key stops working.
   */
  protected async createKey(): Promise<void> {
    const overview = this.overview();
    if (!overview) return;
    if (this.activation()) {
      const ok = await this.confirm.ask({ titleKey: 'portal.tenants.activation.replaceTitle', messageKey: 'portal.tenants.activation.replaceMessage', color: 'warning' });
      if (!ok) return;
    }
    const ref = this.modals.open(
      IssueLicenceModal,
      { data: { tenantId: this.tenantId(), code: this.code(), country: this.country(), defaults: overview.defaults, mode: 'activation' } satisfies IssueLicenceData },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((made) => {
      const result = made as CreatedActivation | undefined;
      if (!result?.key) return;
      this.newKey.set(result.key);
      this.activation.set(result.activation);
    });
  }

  /** The key may license one more installation: the server PC was replaced. */
  protected async resetKey(): Promise<void> {
    const ok = await this.confirm.ask({ titleKey: 'portal.tenants.activation.resetTitle', messageKey: 'portal.tenants.activation.resetMessage', color: 'warning' });
    if (!ok) return;
    this.keyBusy.set(true);
    this.api
      .resetActivation(this.tenantId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ activation }) => {
          this.keyBusy.set(false);
          this.activation.set(activation);
        },
        error: () => this.keyBusy.set(false),
      });
  }

  /** The key stops working. A licence it already issued runs to its end date. */
  protected async revokeKey(): Promise<void> {
    const ok = await this.confirm.ask({ titleKey: 'portal.tenants.activation.revokeTitle', messageKey: 'portal.tenants.activation.revokeMessage', color: 'error' });
    if (!ok) return;
    this.keyBusy.set(true);
    this.api
      .revokeActivation(this.tenantId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.keyBusy.set(false);
          this.activation.set(null);
          this.newKey.set(null);
        },
        error: () => this.keyBusy.set(false),
      });
  }

  protected async copyKey(): Promise<void> {
    const key = this.newKey();
    if (!key) return;
    try {
      await navigator.clipboard.writeText(key);
      this.toaster.show({ icon: 'circle-check', message: this.transloco.translate('portal.tenants.activation.copied'), type: 'success' });
    } catch {
      // No clipboard (an insecure LAN address): the key is selectable in the box.
    }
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

  /** Space Link on this licence: until when (and whether that is past), left out, or included with no end (before 2026-12-04). */
  protected linkOf(licence: OfflineLicence) {
    const link = licenceLink(licence);
    return link.kind === 'until' ? { ...link, past: Date.parse(link.until) <= Date.now() } : { ...link, past: false };
  }
}
