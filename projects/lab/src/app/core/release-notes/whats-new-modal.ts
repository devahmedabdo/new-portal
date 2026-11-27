import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalShell } from '@space/ui-modal';
import { Btn } from '@space/ui';

import { ReleaseNoteCard } from './release-note-card';
import { ReleaseNote } from './release-notes';

export interface WhatsNewData {
  notes: ReleaseNote[];
}

/**
 * "What's new" — the release notes this user has not been shown, newest
 * first, opened once on their first visit after a publish. Closing it, either
 * way, is what marks them seen (`WhatsNewService`); "all updates" leads to the
 * page that keeps every note there has been.
 */
@Component({
  selector: 'app-whats-new-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, Btn, ReleaseNoteCard],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.releaseNotes.whatsNew')" size="lg" variant="top">
        <div class="flex flex-col gap-6" data-whats-new>
          @for (note of data.notes; track note._id; let last = $last) {
            <app-release-note-card [note]="note"></app-release-note-card>
            @if (!last) {
              <hr class="border-edge" />
            }
          }
        </div>

        <div modalFooter class="flex w-full flex-wrap items-center justify-between gap-2">
          <sa-btn variant="" icon="star" data-all-updates (clicked)="allUpdates()">{{ t('lis.releaseNotes.allUpdates') }}</sa-btn>
          <sa-btn variant="primary" data-got-it (clicked)="close()">{{ t('lis.releaseNotes.gotIt') }}</sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class WhatsNewModal {
  protected readonly data = inject<WhatsNewData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef);
  private readonly router = inject(Router);

  protected close(): void {
    this.dialogRef.close();
  }

  protected allUpdates(): void {
    this.dialogRef.close();
    void this.router.navigate(['/updates']);
  }
}
