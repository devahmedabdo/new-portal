import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { PermissionsService } from '@space/core-permissions';
import { LangService, LocalizedPipe } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, Datepicker, Icon, Loading, SaControl, ToastService } from '@space/ui';

import { PERM } from '../../core/permissions/perm-keys';
import { AuthService } from '../../core/auth/auth.service';
import { mapEmbedUrl, mapsLink } from '../patient-access/home-visit/home-visit.helpers';
import { HomeVisitsApi } from './data-access/home-visits.api';
import { HomeVisitRow, HomeVisitStatus, addressText } from './data-access/home-visits.models';
import { HomeVisitStatusBadge } from './home-visit-status-badge';

interface HomeVisitModalData {
  id: string;
  /** The list's row, to draw at once while the full request loads. */
  row?: HomeVisitRow;
}

/** `yyyy-MM-dd'T'HH:mm:ss` on this PC's clock — the shape the picker emits and loads. */
function localStamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
}

/**
 * One home-visit request: everything the patient sent, and the laboratory's
 * answer. The answer is the phone call first — the number is the only proof
 * the request is real — so the call and WhatsApp buttons are at the top, and
 * the WhatsApp message is written for staff, ready to send from their own
 * WhatsApp (the confirmation with the time agreed).
 *
 * Closing changes nothing; each answer saves on its own button: Confirm (with
 * the time agreed), Done, Cancel — and the note, which may be written at any
 * stage. A request that is done or cancelled keeps its status.
 */
@Component({
  selector: 'app-home-visit-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    ReactiveFormsModule,
    DatePipe,
    LocalizedPipe,
    ModalShell,
    Alert,
    Btn,
    Datepicker,
    Icon,
    Loading,
    SaControl,
    HomeVisitStatusBadge,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="row()?.name ?? t('lis.homeVisits.title')" [subtitle]="row() ? t('lis.homeVisits.refLabel', { ref: row()!.ref }) : ''"
        size="lg" variant="center" [busy]="saving() !== null">
        @if (!row()) {
          <sa-loading classes="h-48"></sa-loading>
        } @else {
          @let r = row()!;
          <div class="flex flex-col gap-5" data-home-visit-detail>
            <div class="flex flex-wrap items-center gap-2">
              <app-home-visit-status-badge [status]="r.requestStatus" />
              <span class="text-xs text-ink-secondary">{{ t('lis.homeVisits.bookedOn', { date: (r.createdAt | date: 'short') }) }}</span>
            </div>

            <!-- The call first: it is what makes the request real. -->
            <div class="grid gap-2 sm:grid-cols-2">
              <a [href]="'tel:' + r.phone" class="flex items-center gap-3 rounded-xl border border-panel-active p-3 transition hover:bg-panel-hover" data-home-visit-call>
                <span class="flex size-10 items-center justify-center rounded-full bg-primary-600 text-on-brand"><sa-icon icon="call" [size]="20"></sa-icon></span>
                <span class="grid">
                  <span class="text-xs text-ink-secondary">{{ t('lis.homeVisits.call') }}</span>
                  <bdi dir="ltr" class="font-mono font-semibold text-ink">{{ r.phone }}</bdi>
                </span>
              </a>
              @if (whatsappUrl(); as wa) {
                <a [href]="wa" target="_blank" rel="noopener" class="flex items-center gap-3 rounded-xl border border-panel-active p-3 transition hover:bg-panel-hover" data-home-visit-whatsapp>
                  <span class="flex size-10 items-center justify-center rounded-full bg-[#25D366] text-on-brand"><sa-icon icon="whatsapp" [size]="20"></sa-icon></span>
                  <span class="grid">
                    <span class="text-xs text-ink-secondary">{{ t('lis.homeVisits.whatsapp') }}</span>
                    <span class="text-sm font-medium text-ink">{{ t(r.requestStatus === 'confirmed' ? 'lis.homeVisits.whatsappConfirm' : 'lis.homeVisits.whatsappHello') }}</span>
                  </span>
                </a>
              }
            </div>

            <!-- Who the number already belongs to: reception registers the visit on that file, not a new one. -->
            @if (r.patients; as known) {
              @if (known.length) {
                <div class="flex flex-wrap items-center gap-2 rounded-xl bg-primary-50 p-3 text-sm dark:bg-primary-950/40" data-home-visit-known>
                  <sa-icon icon="user-card" [size]="18" class="text-primary-700 dark:text-primary-300"></sa-icon>
                  <span class="text-ink-secondary">{{ t('lis.homeVisits.knownAs') }}</span>
                  @for (patient of known; track patient._id) {
                    @if (canOpenPatients) {
                      <a [routerLink]="['/patients', patient._id]" (click)="close()"
                        class="rounded-full bg-panel px-2.5 py-0.5 font-medium text-primary-700 ring-1 ring-primary-200 hover:underline dark:text-primary-300 dark:ring-primary-800"
                        [attr.data-home-visit-patient]="patient.code">{{ patient.name }} · {{ patient.code }}</a>
                    } @else {
                      <span class="rounded-full bg-panel px-2.5 py-0.5 font-medium text-ink ring-1 ring-panel-active" [attr.data-home-visit-patient]="patient.code">
                        {{ patient.name }} · {{ patient.code }}
                      </span>
                    }
                  }
                </div>
              } @else {
                <p class="flex items-center gap-2 rounded-xl bg-panel-alt p-3 text-sm text-ink-secondary" data-home-visit-new-number>
                  <sa-icon icon="user-add" [size]="18"></sa-icon>
                  {{ t('lis.homeVisits.newNumber') }}
                </p>
              }
            }

            <dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt class="text-xs text-ink-secondary">{{ t('lis.homeVisits.fields.when') }}</dt>
                <dd class="font-medium text-ink">{{ r.preferredDate | date: 'EEEE d MMMM' }} · {{ t('lis.homeVisits.periods.' + r.preferredPeriod) }}</dd>
              </div>
              <div>
                <dt class="text-xs text-ink-secondary">{{ t('lis.homeVisits.fields.persons') }}</dt>
                <dd class="font-medium text-ink">{{ r.persons }}</dd>
              </div>
              <div class="sm:col-span-2">
                <dt class="text-xs text-ink-secondary">{{ t('lis.homeVisits.fields.address') }}</dt>
                <dd class="font-medium text-ink" data-home-visit-address>{{ address() }}</dd>
                @if (r.address.landmark) {
                  <dd class="text-ink-secondary">{{ t('lis.homeVisits.fields.landmark') }}: {{ r.address.landmark }}</dd>
                }
              </div>
            </dl>

            @if (r.location; as at) {
              <div class="overflow-hidden rounded-xl ring-1 ring-panel-active">
                <iframe [src]="mapUrl()" class="block h-52 w-full border-0" loading="lazy" [title]="t('lis.homeVisits.map')"></iframe>
                <div class="flex flex-wrap items-center justify-between gap-2 border-t border-panel-active bg-panel-alt px-3 py-2 text-xs">
                  <span class="text-ink-secondary">
                    @if (at.accuracy) {
                      {{ t('lis.homeVisits.accuracy', { metres: at.accuracy }) }}
                    }
                  </span>
                  <a [href]="directions()" target="_blank" rel="noopener" class="inline-flex items-center gap-1 font-medium text-primary-700 hover:underline dark:text-primary-300" data-home-visit-directions>
                    <sa-icon icon="location" [size]="14"></sa-icon>
                    {{ t('lis.homeVisits.directions') }}
                  </a>
                </div>
              </div>
            }

            @if (r.tests || r.notes) {
              <dl class="grid gap-3 text-sm">
                @if (r.tests) {
                  <div>
                    <dt class="text-xs text-ink-secondary">{{ t('lis.homeVisits.fields.tests') }}</dt>
                    <dd class="whitespace-pre-line text-ink">{{ r.tests }}</dd>
                  </div>
                }
                @if (r.notes) {
                  <div>
                    <dt class="text-xs text-ink-secondary">{{ t('lis.homeVisits.fields.notes') }}</dt>
                    <dd class="whitespace-pre-line text-ink">{{ r.notes }}</dd>
                  </div>
                }
              </dl>
            }

            @if (r.hasPrescription && photoGone()) {
              <p class="flex items-center gap-2 rounded-xl bg-panel-alt p-3 text-sm text-ink-secondary" data-home-visit-prescription-gone>
                <sa-icon icon="image" [size]="18"></sa-icon>
                {{ t('lis.homeVisits.prescriptionGone') }}
              </p>
            } @else if (r.hasPrescription) {
              @if (photoUrl(); as src) {
                <a [href]="src" target="_blank" rel="noopener" class="block overflow-hidden rounded-xl ring-1 ring-panel-active" data-home-visit-prescription>
                  <img [src]="src" [alt]="t('lis.homeVisits.prescription')" class="max-h-96 w-full bg-panel-secondary object-contain" />
                </a>
              } @else {
                <div class="flex flex-wrap items-center gap-3">
                  <sa-btn icon="image" [loading]="photoLoading()" (clicked)="loadPhoto()" data-home-visit-show-prescription>
                    {{ t('lis.homeVisits.showPrescription') }}
                  </sa-btn>
                  @if (r.prescriptionUntil) {
                    <span class="text-xs text-ink-secondary" data-home-visit-prescription-until>
                      {{ t('lis.homeVisits.prescriptionUntil', { date: (r.prescriptionUntil | date: 'd MMM y') }) }}
                    </span>
                  }
                </div>
              }
            }

            @if (r.handledBy) {
              <p class="text-xs text-ink-secondary">
                {{ t('lis.homeVisits.handledBy', { name: (handler() | localized), date: (r.handledAt | date: 'short') }) }}
              </p>
            }

            @if (error(); as message) {
              <sa-alert color="error">{{ message }}</sa-alert>
            }

            @if (canAnswer()) {
              <form [formGroup]="form" class="grid gap-4 rounded-xl bg-panel-alt p-4" data-home-visit-answer>
                @if (!closed()) {
                  <sa-datepicker formControlName="scheduledAt" [range]="false" format="yyyy-MM-dd'T'HH:mm:ss" [show_time]="true"
                    [can_clear]="true" [label]="t('lis.homeVisits.fields.scheduledAt')"></sa-datepicker>
                }
                <sa-control formControlName="staffNote" type="textarea" [rows]="2" [label]="t('lis.homeVisits.fields.staffNote')"
                  [placeholder]="t('lis.homeVisits.fields.staffNotePlaceholder')"></sa-control>
              </form>
            } @else if (r.staffNote) {
              <p class="rounded-xl bg-panel-alt p-3 text-sm text-ink"><span class="text-xs text-ink-secondary">{{ t('lis.homeVisits.fields.staffNote') }}:</span> {{ r.staffNote }}</p>
            }
          </div>
        }

        <div modalFooter class="flex flex-wrap gap-2">
          <sa-btn (clicked)="close()">{{ t('lis.homeVisits.close') }}</sa-btn>
          @if (row() && canAnswer()) {
            @if (closed()) {
              <sa-btn variant="primary" [loading]="saving() === 'note'" (clicked)="save(null, 'note')">{{ t('common.save') }}</sa-btn>
            } @else {
              <sa-btn variant="edge" color="error" icon="x" [loading]="saving() === 'cancelled'" (clicked)="save('cancelled')" data-home-visit-cancel>
                {{ t('lis.homeVisits.cancel') }}
              </sa-btn>
              @if (row()!.requestStatus === 'new') {
                <sa-btn variant="primary" color="success" icon="circle-check" [loading]="saving() === 'confirmed'" (clicked)="save('confirmed')" data-home-visit-confirm>
                  {{ t('lis.homeVisits.confirm') }}
                </sa-btn>
              } @else {
                <sa-btn variant="edge" [loading]="saving() === 'note'" (clicked)="save(null, 'note')">{{ t('common.save') }}</sa-btn>
                <sa-btn variant="primary" icon="check-mark" [loading]="saving() === 'done'" (clicked)="save('done')" data-home-visit-done>
                  {{ t('lis.homeVisits.markDone') }}
                </sa-btn>
              }
            }
          }
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class HomeVisitModal {
  private readonly api = inject(HomeVisitsApi);
  private readonly dialogRef = inject(DialogRef<boolean>);
  private readonly data = inject<HomeVisitModalData>(DIALOG_DATA);
  private readonly transloco = inject(TranslocoService);
  private readonly toaster = inject(ToastService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly lang = inject(LangService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly canAnswer = signal(inject(PermissionsService).has(PERM.visitsUpdate));
  protected readonly canOpenPatients = inject(PermissionsService).has(PERM.patientsView);
  protected readonly row = signal<HomeVisitRow | null>(this.data.row ?? null);
  protected readonly saving = signal<HomeVisitStatus | 'note' | null>(null);
  protected readonly error = signal('');
  protected readonly photoUrl = signal<string | null>(null);
  protected readonly photoLoading = signal(false);
  /** Deleted by itself — past its date, or the server no longer has it. */
  private readonly photoMissing = signal(false);
  protected readonly photoGone = computed(() => {
    const until = this.row()?.prescriptionUntil;
    return this.photoMissing() || (!!until && new Date(until).getTime() <= Date.now());
  });
  /** Something was saved: the list asks again when this closes. */
  private changed = false;

  protected readonly form = new FormGroup({
    scheduledAt: new FormControl<string | null>(localStamp(this.data.row?.scheduledAt)),
    staffNote: new FormControl(this.data.row?.staffNote ?? '', { nonNullable: true }),
  });

  protected readonly closed = computed(() => {
    const status = this.row()?.requestStatus;
    return status === 'done' || status === 'cancelled';
  });

  protected readonly address = computed(() =>
    addressText(this.row()?.address, {
      building: this.transloco.translate('lis.homeVisits.fields.building'),
      floor: this.transloco.translate('lis.homeVisits.fields.floor'),
      apartment: this.transloco.translate('lis.homeVisits.fields.apartment'),
    }),
  );

  protected readonly mapUrl = computed<SafeResourceUrl | null>(() => {
    const at = this.row()?.location;
    // Numbers only go into it (`mapEmbedUrl`), so the frame's address can be trusted.
    return at ? this.sanitizer.bypassSecurityTrustResourceUrl(mapEmbedUrl(at.lat, at.lng)) : null;
  });

  protected readonly directions = computed(() => {
    const at = this.row()?.location;
    return at ? mapsLink(at.lat, at.lng) : '';
  });

  protected readonly handler = computed(() => {
    const by = this.row()?.handledBy;
    if (!by || typeof by === 'string') return '';
    return by.name ?? by.username ?? '';
  });

  /**
   * WhatsApp from staff's own phone or WhatsApp Web, with the message written:
   * a greeting while the request is new, the confirmation with the time once it
   * is agreed. Nothing is sent from here.
   */
  protected readonly whatsappUrl = computed(() => {
    const r = this.row();
    if (!r?.waNumber) return null;
    const tenant = this.auth.tenantInfo();
    const labName = tenant ? (this.lang.lang() === 'en' ? tenant.name?.en || tenant.name?.ar : tenant.name?.ar || tenant.name?.en) ?? '' : '';
    const when = r.scheduledAt
      ? new Intl.DateTimeFormat(this.lang.lang() === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(r.scheduledAt))
      : '';
    const key = r.requestStatus === 'confirmed' && when ? 'lis.homeVisits.messageConfirmed' : 'lis.homeVisits.messageHello';
    const text = this.transloco.translate(key, { name: r.name, lab: labName, when, ref: r.ref });
    return `https://wa.me/${r.waNumber}?text=${encodeURIComponent(text)}`;
  });

  constructor() {
    // The list's row draws at once; the request itself is read afresh (another PC may have answered it).
    this.api.get(this.data.id).subscribe({
      next: (row) => this.adopt(row),
      error: (error: unknown) => this.error.set(this.message(error)),
    });
    this.destroyRef.onDestroy(() => {
      const url = this.photoUrl();
      if (url) URL.revokeObjectURL(url);
    });
  }

  protected loadPhoto(): void {
    const r = this.row();
    if (!r || this.photoLoading()) return;
    this.photoLoading.set(true);
    this.api.prescription(r._id).subscribe({
      next: (blob) => {
        this.photoLoading.set(false);
        this.photoUrl.set(URL.createObjectURL(blob));
      },
      error: (error: unknown) => {
        this.photoLoading.set(false);
        if ((error as { status?: number } | null)?.status === 404) this.photoMissing.set(true);
        else this.error.set(this.transloco.translate('lis.homeVisits.prescriptionFailed'));
      },
    });
  }

  /** One answer: a status (with the time and the note as they stand), or the note alone. */
  protected save(status: HomeVisitStatus | null, as: 'note' | null = null): void {
    const r = this.row();
    if (!r || this.saving()) return;
    const v = this.form.getRawValue();
    const scheduled = v.scheduledAt ? new Date(v.scheduledAt) : null;
    this.saving.set(status ?? as ?? 'note');
    this.error.set('');
    this.api
      .update(r._id, {
        ...(status ? { requestStatus: status } : {}),
        ...(this.closed() ? {} : { scheduledAt: scheduled && !Number.isNaN(scheduled.getTime()) ? scheduled.toISOString() : null }),
        staffNote: v.staffNote.trim(),
      })
      .subscribe({
        next: (saved) => {
          this.saving.set(null);
          this.changed = true;
          this.adopt(saved);
          this.toaster.show({ message: this.transloco.translate('lis.homeVisits.saved'), icon: 'circle-check', type: 'success' });
        },
        error: (error: unknown) => {
          this.saving.set(null);
          this.error.set(this.message(error));
        },
      });
  }

  protected close(): void {
    this.dialogRef.close(this.changed);
  }

  private adopt(row: HomeVisitRow): void {
    this.row.set(row);
    this.form.setValue({ scheduledAt: localStamp(row.scheduledAt), staffNote: row.staffNote ?? '' }, { emitEvent: false });
  }

  private message(error: unknown): string {
    if (error instanceof ApiError && error.message && error.status !== 0) return error.message;
    return this.transloco.translate('common.error');
  }
}
