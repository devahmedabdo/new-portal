import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space-core-http';
import { LocalizedPipe } from '@space-core-translate';
import { ConfirmService, ModalShell } from '@space-ui/modal';
import { Alert, Btn, Loading, Option, SaControl, Select, ToastService } from '@space-ui/ui';

import { ObjectId } from '../../core/models/lis.models';
import { ValueType } from '../../core/models/lis.enums';
import { ReferenceProfilesApi } from './data-access/reference-profiles.api';
import {
  ParameterReference,
  ParameterReferencePayload,
  formatRange,
  referenceProfileOf,
} from './data-access/reference-profiles.models';
import { ConditionsSummary } from './conditions-summary';

export interface ParameterReferencesData {
  parameterId: ObjectId;
  /** Shown in the header so the operator knows which parameter they are on. */
  parameterLabel: string;
  unit?: string | null;
  valueType?: ValueType;
}

/** The row being added or edited. One at a time — an upsert is per profile. */
interface Draft {
  profile: ObjectId | null;
  normalFrom: number | null;
  normalTo: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  textOptions: string;
  displayText: string;
}

const EMPTY_DRAFT: Draft = {
  profile: null,
  normalFrom: null,
  normalTo: null,
  criticalLow: null,
  criticalHigh: null,
  textOptions: '',
  displayText: '',
};

/**
 * The reference values for ONE test parameter (API guide section 13).
 *
 * This is the second half of the feature: a profile says *who* an interval
 * applies to and carries no numbers, and this screen supplies the numbers for
 * this parameter under each profile. One profile — `Female 12–18` — is reused by
 * every parameter that needs it, so the lab writes the population once and the
 * values many times.
 *
 * Rows are upserted BY PROFILE: saving the same profile again replaces its
 * numbers rather than adding a second row, which is why the editor works on one
 * row at a time and why picking an already-configured profile loads it for edit.
 */
@Component({
  selector: 'app-parameter-references-modal',
  templateUrl: './parameter-references-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    ModalShell,
    SaControl,
    Select,
    Option,
    Btn,
    Alert,
    Loading,
    LocalizedPipe,
    ConditionsSummary,
  ],
})
export class ParameterReferencesModal {
  private readonly api = inject(ReferenceProfilesApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef<boolean>);

  protected readonly data = inject<ParameterReferencesData>(DIALOG_DATA);

  protected readonly rows = signal<ParameterReference[]>([]);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected readonly draft = signal<Draft>({ ...EMPTY_DRAFT });
  protected readonly editorOpen = signal(false);

  protected readonly profileOf = referenceProfileOf;
  protected readonly formatRange = formatRange;

  /** Text parameters are configured with allowed values, not a numeric band. */
  protected readonly isText = computed(() => this.data.valueType === 'text');

  /**
   * With no rows the parameter is still on its legacy gender+age ranges. Saying
   * so is the point: adding the first row here is what migrates it.
   */
  protected readonly onLegacyRanges = computed(() => !this.loading() && this.rows().length === 0);

  protected readonly canSave = computed(() => !!this.draft().profile && !this.saving());

  constructor() {
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.api.parameterReferences(this.data.parameterId).subscribe({
      next: (rows) => {
        this.rows.set(rows ?? []);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.serverError.set(
          error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
        );
        this.loading.set(false);
      },
    });
  }

  protected openEditor(): void {
    this.draft.set({ ...EMPTY_DRAFT });
    this.editorOpen.set(true);
  }

  /** Editing an existing row is the same upsert, pre-filled. */
  protected edit(row: ParameterReference): void {
    const profile = referenceProfileOf(row);
    this.draft.set({
      profile: profile?._id ?? (row.profile as ObjectId),
      normalFrom: row.normalFrom ?? null,
      normalTo: row.normalTo ?? null,
      criticalLow: row.criticalLow ?? null,
      criticalHigh: row.criticalHigh ?? null,
      textOptions: (row.textOptions ?? []).join(', '),
      displayText: row.displayText ?? '',
    });
    this.editorOpen.set(true);
  }

  protected patchDraft(patch: Partial<Draft>): void {
    this.draft.update((draft) => ({ ...draft, ...patch }));
  }

  protected cancelEditor(): void {
    this.editorOpen.set(false);
    this.draft.set({ ...EMPTY_DRAFT });
  }

  protected save(): void {
    const draft = this.draft();
    if (!draft.profile || this.saving()) return;

    // Blank number fields are omitted, not sent as null: a parameter may
    // legitimately have a normal band and no critical thresholds, and vice versa.
    const payload: ParameterReferencePayload = {
      profile: draft.profile,
      ...(draft.normalFrom !== null ? { normalFrom: draft.normalFrom } : {}),
      ...(draft.normalTo !== null ? { normalTo: draft.normalTo } : {}),
      ...(draft.criticalLow !== null ? { criticalLow: draft.criticalLow } : {}),
      ...(draft.criticalHigh !== null ? { criticalHigh: draft.criticalHigh } : {}),
      ...(draft.displayText.trim() ? { displayText: draft.displayText.trim() } : {}),
    };

    const textOptions = draft.textOptions
      .split(',')
      .map((option) => option.trim())
      .filter(Boolean);
    if (textOptions.length) payload.textOptions = textOptions;

    this.saving.set(true);
    this.serverError.set(null);

    this.api.setParameterReference(this.data.parameterId, payload).subscribe({
      next: () => {
        this.saving.set(false);
        this.editorOpen.set(false);
        this.draft.set({ ...EMPTY_DRAFT });
        this.toaster.show({
          icon: 'circle-check',
          message: this.transloco.translate('lis.referenceProfiles.params.saved'),
          type: 'success',
        });
        this.load();
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.serverError.set(
          error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
        );
      },
    });
  }

  protected remove(row: ParameterReference): void {
    const profileId = referenceProfileOf(row)?._id ?? (row.profile as ObjectId);
    void this.confirm
      .ask({
        titleKey: 'lis.referenceProfiles.params.removeTitle',
        messageKey: 'lis.referenceProfiles.params.removeMessage',
        color: 'error',
        action: () => this.api.removeParameterReference(this.data.parameterId, profileId),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.referenceProfiles.params.removed'),
          type: 'error',
          header: this.transloco.translate('common.deleted'),
        });
        this.load();
      });
  }

  protected close(): void {
    this.dialogRef.close(true);
  }
}
