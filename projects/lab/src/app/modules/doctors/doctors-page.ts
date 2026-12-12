import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, ToastService } from '@space/ui';
import { Router, RouterLink } from '@angular/router';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { DoctorTitlePipe } from '../../shared/doctor-title/doctor-title.pipe';
import { DoctorsApi } from './data-access/doctors.api';
import { DoctorRow } from './data-access/doctors.models';
import { DoctorFormModal } from './doctor-form-modal';
import { MAX_MERGED } from '../merge/data-access/merge.models';
import { injectOpenMerge } from '../merge/merge-kind';

/**
 * Doctors (`/doctors`) — the doctors who refer patients, and whom a visit names.
 *
 * Reception rarely comes here: typing a new name in a visit's doctor field adds
 * the doctor to this list when the visit is saved. This page is for correcting a
 * name, adding a specialty or phone, and retiring a doctor — deleting one keeps
 * his name on the visits that already name him.
 */
@Component({
  selector: 'app-doctors-page',
  templateUrl: './doctors-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Toolbar, DataTable, Btn, Badge, HasPermDirective, RouterLink, DoctorTitlePipe],
  providers: [
    ...provideModal(),
    provideDataTable<DoctorRow>({
      fetch: (query) => inject(DoctorsApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'lis.doctors.fields.name', fixed: true },
        { key: 'specialty', labelKey: 'lis.doctors.fields.specialty' },
        { key: 'phone', labelKey: 'lis.doctors.fields.phone', hideable: true },
        { key: 'commission', labelKey: 'lis.doctors.commission.column' },
        { key: 'notes', labelKey: 'lis.doctors.fields.notes', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.doctors.searchPlaceholder' },

      // The doctors picked, side by side — spellings the duplicates list cannot pair.
      bulkActions: {
        actions: [{ id: 'merge', labelKey: 'lis.merge.doctors.bulk', icon: 'merge', perm: PERM.doctorsMerge }],
        trackBy: (row) => row._id,
        onAction: (_action, rows, host) => {
          const store = injectDataTable<DoctorRow>();
          injectOpenMerge()('doctors', rows.slice(0, MAX_MERGED + 1).map((row) => row._id), () => {
            host.selection.set([]);
            store.revalidate();
          });
        },
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.doctors.emptyTitle',
          descriptionKey: 'lis.doctors.emptyHint',
          actions: [
            {
              labelKey: 'lis.doctors.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.doctorsCreate,
              run: () => inject(ModalService).open(DoctorFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.doctors.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DoctorsPage {
  protected readonly PERM = PERM;

  private readonly api = inject(DoctorsApi);
  private readonly store = injectDataTable<DoctorRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);

  protected openDoctor(id: string): void {
    void this.router.navigate(['/doctors', id]);
  }

  /** Deep-linkable create/edit: `?doctor=new` or `?doctor=<id>`. */
  protected readonly doctorRoute = injectModalHost().bind({
    param: 'doctor',
    open: (value: unknown) => {
      const ref = this.modalService.open(DoctorFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /** Soft delete. The visits that already name him keep his name. */
  protected remove(row: DoctorRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.doctors.deleteTitle',
        messageKey: 'lis.doctors.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.doctors.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
