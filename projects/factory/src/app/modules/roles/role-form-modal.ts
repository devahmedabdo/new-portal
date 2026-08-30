import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { LocalizedPipe } from '@space-core-translate';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Alert, Badge, Btn, SaControl, Selection } from '@space-ui/ui';

import { LocalizedText, ObjectId } from '../../core/models/erp.models';
import {
  catalogueCodes,
  PermissionGroup,
  PermissionModule,
} from '../../core/permissions/perm-catalog';
import { RolesApi } from '../users/data-access/users.api';
import { ErpRolePayload, ErpRoleRow } from '../users/data-access/users.models';

interface RoleModalData {
  value: string;
}

/**
 * Create or edit an ERP role.
 *
 * Permissions come from `GET /roles/permissions` — the server's own
 * `ERP_PERMISSIONS`, grouped and already labelled in both languages. Fetching
 * it rather than mirroring the table here means the picker can never offer a
 * code the server would reject, and the codes each new ERP module ships
 * (inventory, purchasing, production…) appear without a frontend release.
 *
 * `permissions` is REPLACED wholesale on save, not merged — which is exactly
 * what a checkbox group produces. That is also why codes a loaded role carries
 * but this catalogue does not list are KEPT and flagged rather than silently
 * dropped: an older build must not be able to revoke a newer permission just by
 * somebody opening a role and pressing save.
 *
 * An empty selection is allowed by the API (it defaults to `[]`), but a role
 * that can sign in and see nothing is almost always a mistake, so the form
 * requires at least one.
 */
@Component({
  selector: 'app-role-form-modal',
  templateUrl: './role-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Selection,
    Btn,
    Badge,
    Alert,
    LocalizedPipe,
  ],
  providers: [
    provideFormStore<ErpRoleRow | null, ErpRoleRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          permissions: fb.control<string[]>([], Validators.required),
          isSystem: fb.control(false),
        });
      },
      load: () => {
        const { value } = inject<RoleModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(RolesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              permissions: row.permissions ?? [],
              isSystem: !!row.isSystem,
            }
          : { id: null, name: { ar: '', en: '' }, permissions: [], isSystem: false },
      submit: (value) => {
        const v = value as unknown as {
          id: ObjectId | null;
          name: LocalizedText;
          permissions: string[];
        };
        const api = inject(RolesApi);
        const body: ErpRolePayload = { name: v.name, permissions: v.permissions };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.roles.saved',
      embedded: true,
    }),
  ],
})
export class RoleFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<ErpRoleRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<RoleModalData>(DIALOG_DATA).value === 'new';

  private readonly api = inject(RolesApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly catalogue = signal<readonly PermissionGroup[]>([]);
  protected readonly catalogueLoading = signal(true);

  /** The granted codes, mirrored from the form control for fast lookups. */
  private readonly granted = signal<ReadonlySet<string>>(new Set());
  protected readonly grantedCount = computed(() => this.granted().size);

  /**
   * System roles are locked server-side. Their permissions are a snapshot taken
   * at first boot and a release adding ERP modules does NOT widen them, so this
   * modal is where an administrator would expect to tick the new boxes — on an
   * ordinary role, not on this one.
   */
  private readonly locked = signal(false);
  protected readonly editable = computed(() => !this.locked());

  /** Codes on the role that this catalogue does not list — kept on save. */
  protected readonly unknownCodes = computed(() => {
    const known = catalogueCodes(this.catalogue());
    if (!known.length) return [];
    return [...this.granted()].filter((code) => !known.includes(code));
  });

  constructor() {
    this.api
      .permissionCatalogue()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (catalogue) => {
          this.catalogue.set(catalogue);
          this.catalogueLoading.set(false);
        },
        error: () => this.catalogueLoading.set(false),
      });

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      // A truthy result tells the list behind this modal a save landed.
      .subscribe(() => this.dialogRef.close(true));

    this.form
      .get('permissions')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((codes: string[] | null) => this.granted.set(new Set(codes ?? [])));

    effect(() => {
      if (this.store.status() !== 'loaded') return;
      if (!this.form.getRawValue()['isSystem'] || this.locked()) return;
      this.locked.set(true);
      this.form.disable();
    });
  }

  protected has(code: string): boolean {
    return this.granted().has(code);
  }

  protected toggle(code: string, checked: boolean): void {
    const next = new Set(this.granted());
    if (checked) next.add(code);
    else next.delete(code);
    this.commit(next);
  }

  /** Whole-module toggle — the fastest way to build a role. */
  protected toggleModule(module: PermissionModule, checked: boolean): void {
    const next = new Set(this.granted());
    for (const permission of module.permissions) {
      if (checked) next.add(permission.code);
      else next.delete(permission.code);
    }
    this.commit(next);
  }

  protected moduleState(module: PermissionModule): 'none' | 'some' | 'all' {
    const owned = module.permissions.filter((permission) => this.has(permission.code)).length;
    if (owned === 0) return 'none';
    return owned === module.permissions.length ? 'all' : 'some';
  }

  private commit(codes: Set<string>): void {
    const control = this.form.get('permissions');
    control?.setValue([...codes]);
    control?.markAsDirty();
  }
}
