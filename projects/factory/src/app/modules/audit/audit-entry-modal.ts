import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Loading } from '@space/ui';

import { AuditLogsApi } from '../../core/services/audit-logs.api';
import { AuditLogRow, auditValue } from '../../core/models/erp.models';
import { actionColor, actionIcon } from './audit-actions';

export interface AuditEntryModalData {
  entry: AuditLogRow;
  /** Opens on the record's history rather than on this one entry. */
  focus?: 'history';
}

/**
 * One audit entry in full, and everything else that ever happened to the same
 * record.
 *
 * The list answers "what happened"; this answers the two questions it raises —
 * "what exactly was stored" and "what else has been done to this record". The
 * second is `GET /audit-logs/entity/:id`, an endpoint that existed from the
 * start with nothing calling it.
 *
 * The stored payloads are shown last and raw. They are asymmetrical — the whole
 * previous document against a patch — which is why the diff above them is the
 * thing to read; these are here for the case where the diff is not enough.
 */
@Component({
  selector: 'app-audit-entry-modal',
  templateUrl: './audit-entry-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, ModalShell, Btn, Badge, Alert, Loading],
})
export class AuditEntryModal implements OnInit {
  private readonly data = inject<AuditEntryModalData>(DIALOG_DATA);
  protected readonly entry = signal(this.data.entry);
  protected readonly focus = this.data.focus ?? null;
  protected readonly actionColor = actionColor;
  protected readonly actionIcon = actionIcon;

  protected readonly history = signal<AuditLogRow[]>([]);
  protected readonly loadingHistory = signal(false);

  private readonly api = inject(AuditLogsApi);
  private readonly lang = inject(LangService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /** Everything but this entry — this one is already on screen above. */
  protected readonly otherEntries = computed(() =>
    this.history().filter((row) => String(row._id) !== String(this.entry()._id)),
  );

  protected readonly beforeJson = computed(() => this.pretty(this.entry().oldData));
  protected readonly afterJson = computed(() => this.pretty(this.entry().newData));

  ngOnInit(): void {
    const entityId = this.entry().entityId;
    if (!entityId) return;

    this.loadingHistory.set(true);
    this.api
      .forEntity(entityId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.history.set(rows);
          this.loadingHistory.set(false);
        },
        error: () => this.loadingHistory.set(false),
      });
  }

  protected value(input: unknown): string {
    return auditValue(input, this.lang.lang());
  }

  protected close(): void {
    this.dialogRef.close();
  }

  private pretty(payload: Record<string, unknown> | null | undefined): string {
    if (!payload || !Object.keys(payload).length) return '';
    try {
      return JSON.stringify(payload, null, 2);
    } catch {
      return String(payload);
    }
  }
}
