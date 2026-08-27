import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { LocalizedPipe } from '@space-core-translate';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Alert, Badge, Btn, SaControl, Selection } from '@space-ui/ui';

import { LocalizedText, ObjectId } from '../../core/models/lis.models';
import {
  ALL_PERMISSION_CODES,
  PERMISSION_CATALOG,
  PermissionModule,
} from '../../core/permissions/perm-catalog';
import { RolesApi } from '../users/data-access/users.api';
import { RolePayload, RoleRow } from '../users/data-access/users.models';

interface RoleModalData {
  value: string;
}

/**
 * Create / edit a role (API guide section 7.2).
 *
 * Permissions are picked from the grouped catalogue, module by module. The
 * server validates every code against its own list — an unrecognised one
 * fails the whole save with `422 invalid_permission` — so codes a loaded role
 * carries that this build does not know about are kept and shown separately
 * rather than silently dropped.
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
    provideFormStore<RoleRow | null, RoleRow>({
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
        const v = value as {
          id: ObjectId | null;
          name: LocalizedText;
          permissions: string[];
        };
        const api = inject(RolesApi);
        const body: RolePayload = { name: v.name, permissions: v.permissions };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.roles.saved',
      embedded: true,
    }),
  ],
})
export class RoleFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<RoleRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<RoleModalData>(DIALOG_DATA).value === 'new';
  protected readonly catalog = PERMISSION_CATALOG;

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /** The granted codes, mirrored from the form control for fast lookups. */
  private readonly granted = signal<ReadonlySet<string>>(new Set());
  protected readonly grantedCount = computed(() => this.granted().size);

  /** System roles are locked server-side; the modal renders them read-only. */
  private readonly locked = signal(false);
  protected readonly editable = computed(() => !this.locked());

  /**
   * Codes the role carries that this build's catalogue does not list — kept
   * on save so an older UI cannot quietly revoke a newer permission.
   */
  protected readonly unknownCodes = computed(() =>
    [...this.granted()].filter((code) => !ALL_PERMISSION_CODES.includes(code)),
  );

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close());

    this.form
      .get('permissions')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((codes: string[] | null) => this.granted.set(new Set(codes ?? [])));

    effect(() => {
      if (this.store.status() !== 'loaded') return;
      if (!this.form.getRawValue().isSystem || this.locked()) return;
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
