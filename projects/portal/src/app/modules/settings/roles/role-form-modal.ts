import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Badge, Btn, Loading, SaControl, Selection, StatusChanger } from '@space-ui/ui';
import { of, switchMap } from 'rxjs';

import { Id } from '../../../core/models/hd.models';
import { RolesApi } from '../data-access/settings.api';
import {
  EMPTY_LOCALIZED,
  grantedPermissionIds,
  PermissionGroup,
  RecordStatus,
  RolePayload,
  RoleRow,
} from '../data-access/settings.models';

interface RoleModalData {
  value: 'new' | RoleRow;
}

/**
 * Create / edit a role and what it may do.
 *
 * The permission catalogue is grouped by module (`Users`, `Sales`, …) exactly
 * as the API groups it, and each group gets a select-all. That grouping is the
 * server's, not ours — a module the backend adds appears here with no frontend
 * change, which is the whole reason the codes are not hardcoded.
 */
@Component({
  selector: 'app-role-form-modal',
  templateUrl: './role-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    FormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Selection,
    StatusChanger,
    Badge,
    Btn,
    Loading,
  ],
  providers: [
    provideFormStore<RoleRow | null, RoleRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          title: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          status: fb.control<RecordStatus>(1),
          permissions: fb.control<Id[]>([]),
        });
      },
      load: () => {
        const { value } = inject<RoleModalData>(DIALOG_DATA);
        // The list row carries no `permissions`; the detail read does.
        return value === 'new' ? of(null) : inject(RolesApi).get(value.uuid);
      },
      toForm: (row) => ({
        title: row?.title ?? { ...EMPTY_LOCALIZED },
        status: row ? (row.status ?? 1) : 1,
        permissions: grantedPermissionIds(row?.permissions),
      }),
      submit: (value) => {
        const v = value as {
          title: { ar: string; en: string };
          status: RecordStatus;
          permissions: Id[];
        };
        const { value: target } = inject<RoleModalData>(DIALOG_DATA);
        const api = inject(RolesApi);

        const body: RolePayload = {
          title: v.title,
          status: v.status,
          permissions: v.permissions,
        };

        if (target !== 'new') return api.update(target.uuid, body);

        /*
         * Create takes ONLY the title — that is the observed contract, and
         * sending grants alongside it is not something this endpoint accepts.
         * So the role is created and then immediately updated with its grants,
         * which keeps this a single action for the user.
         *
         * If the second call fails the role exists but ungranted; reopening it
         * and saving again fixes that, and the error surfaces normally.
         */
        return api
          .create({ title: v.title } as RolePayload)
          .pipe(switchMap((created) => api.update(created.uuid, body)));
      },
      successToastKey: 'hd.settings.roles.saved',
      embedded: true,
    }),
  ],
})
export class RoleFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<RoleRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<RoleModalData>(DIALOG_DATA).value === 'new';

  private readonly api = inject(RolesApi);
  private readonly dialogRef = inject(DialogRef);

  protected readonly groups = signal<PermissionGroup[]>([]);
  protected readonly loadingCatalogue = signal(true);

  /**
   * Mirrored from the control so lookups are O(1) per checkbox.
   *
   * Keyed by `String(id)` rather than by the id itself: the catalogue numbers
   * its permissions and a grants payload may quote them, and `152 !== '152'`
   * would leave every box unticked with nothing visibly wrong. The map keeps
   * the original values so what goes back to the server is what came from it.
   */
  private readonly granted = signal<ReadonlyMap<string, Id>>(new Map());
  protected readonly grantedCount = computed(() => this.granted().size);

  constructor() {
    const destroyRef = inject(DestroyRef);

    this.store.saved$
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => this.dialogRef.close(true));

    this.api
      .ensureCatalogue()
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe({
        next: (groups) => {
          this.groups.set(groups);
          this.loadingCatalogue.set(false);
        },
        error: () => this.loadingCatalogue.set(false),
      });

    this.form
      .get('permissions')!
      .valueChanges.pipe(takeUntilDestroyed(destroyRef))
      .subscribe((ids) =>
        this.granted.set(new Map(((ids as Id[]) ?? []).map((id) => [String(id), id]))),
      );
  }

  protected has(id: Id): boolean {
    return this.granted().has(String(id));
  }

  protected toggle(id: Id, checked: boolean): void {
    const next = new Map(this.granted());
    if (checked) next.set(String(id), id);
    else next.delete(String(id));
    this.commit(next);
  }

  protected allChecked(group: PermissionGroup): boolean {
    return group.items.length > 0 && group.items.every((item) => this.has(item.id));
  }

  protected toggleGroup(group: PermissionGroup, checked: boolean): void {
    const next = new Map(this.granted());
    for (const item of group.items) {
      if (checked) next.set(String(item.id), item.id);
      else next.delete(String(item.id));
    }
    this.commit(next);
  }

  protected selectAll(checked: boolean): void {
    const next = new Map<string, Id>();
    if (checked) {
      for (const group of this.groups()) {
        for (const item of group.items) next.set(String(item.id), item.id);
      }
    }
    this.commit(next);
  }

  /** Group heading — the API's module name, humanised only for display. */
  protected groupLabel(group: PermissionGroup): string {
    return group.title ?? group.name ?? '—';
  }

  private commit(granted: ReadonlyMap<string, Id>): void {
    this.form.get('permissions')!.setValue([...granted.values()]);
    this.form.markAsDirty();
  }
}
