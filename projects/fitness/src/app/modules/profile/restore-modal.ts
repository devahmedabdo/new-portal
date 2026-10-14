import { DialogRef, DIALOG_DATA } from '@angular/cdk/dialog';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Btn, Icon } from '@space/ui';

import { BACKUP_COLLECTIONS, ReadBackup, backupSize } from '../../core/backup/backup';
import { BackupService } from '../../core/backup/backup.service';
import '../../core/locale';
import { Toaster } from '../../shared/toaster';

/**
 * What a backup file holds, and what restoring it will do — before anything
 * is written. Restoring ADDS: nothing on the device is deleted, and only what
 * the backup also has is replaced by its copy (see `BackupService.restore`).
 */
@Component({
  selector: 'app-restore-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, Btn, Icon, DatePipe, DecimalPipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('fit.backup.restoreTitle')" size="md">
        <div class="grid gap-3">
          @if (backup.exportedAt) {
            <p class="text-sm text-ink-secondary">
              {{ t('fit.backup.exportedAt', { date: (backup.exportedAt | date: 'd MMMM y, h:mm a' : undefined : lang.lang()) }) }}
            </p>
          }

          <ul class="grid grid-cols-2 gap-2">
            @for (row of counts; track row.name) {
              <li class="rounded-xl bg-panel-secondary p-3">
                <p class="tnum text-lg font-bold text-ink">{{ row.count | number }}</p>
                <p class="text-[11px] text-ink-secondary">{{ t('fit.backup.collections.' + row.name) }}</p>
              </li>
            }
            @if (backup.profile) {
              <li class="flex items-center gap-2 rounded-xl bg-panel-secondary p-3 text-sm text-ink">
                <sa-icon class="shrink-0 text-brand" icon="user" [size]="18"></sa-icon>
                {{ t('fit.backup.withProfile') }}
              </li>
            }
          </ul>

          @if (!total && !backup.profile) {
            <p class="text-sm text-ink-secondary">{{ t('fit.backup.nothing') }}</p>
          }
          @if (backup.skipped) {
            <p class="text-xs text-warning-700 dark:text-warning-300">{{ t('fit.backup.skipped', { count: backup.skipped }) }}</p>
          }
          <p class="text-xs text-ink-secondary">{{ t('fit.backup.restoreNote') }}</p>
        </div>

        <ng-container modalFooter>
          <sa-btn (clicked)="dialogRef.close()">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" color="success" icon="cloud-upload" [disabled]="!total && !backup.profile" (clicked)="restore()">
            {{ t('fit.backup.restore') }}
          </sa-btn>
        </ng-container>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class RestoreModal {
  protected readonly backup = inject<ReadBackup>(DIALOG_DATA);
  protected readonly dialogRef = inject(DialogRef);
  protected readonly lang = inject(LangService);
  private readonly service = inject(BackupService);
  private readonly toaster = inject(Toaster);

  protected readonly counts = BACKUP_COLLECTIONS.map((name) => ({ name, count: this.backup.rows[name].length })).filter((row) => row.count);
  protected readonly total = backupSize(this.backup);

  protected restore(): void {
    const count = this.service.restore(this.backup);
    this.toaster.success('fit.backup.restored', { count });
    this.dialogRef.close(true);
  }
}
