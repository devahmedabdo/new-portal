import { DestroyRef, inject, Type } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import { ConfirmService } from '@space/ui-modal';
import { ToastService } from '@space/ui';
import { injectDataTable } from '@space/ui-entity';

import { ObjectId } from '../../core/models/erp.models';

/**
 * The confirm → restore → toast → reload sequence every restore queue repeats.
 *
 * `DeletedRecordsPage` covers the modules whose rows are a code and a name, and
 * deliberately refuses the rest: folding in a record that has neither would give
 * two columns blank on every row. But the *mechanics* of restoring are identical
 * whatever the row looks like, so the screens that must render their own columns
 * — the shift timeline, attendance, leave balances and leave requests — share
 * this rather than each carrying its own copy.
 *
 * Call it in a field initialiser: it injects, so it needs an injection context.
 */
export function injectRestoreAction<T extends { _id: ObjectId }>(config: {
  api: Type<{ restore(id: ObjectId): Observable<unknown> }>;
  /** Defaults to the shared "this comes back" copy. */
  messageKey?: string;
  restoredToastKey: string;
}): (row: T) => void {
  const api = inject(config.api);
  const store = injectDataTable<T>();
  const confirm = inject(ConfirmService);
  const toaster = inject(ToastService);
  const transloco = inject(TranslocoService);
  const destroyRef = inject(DestroyRef);

  return (row: T) => {
    void confirm
      .ask({
        titleKey: 'factory.deleted.restoreTitle',
        messageKey: config.messageKey ?? 'factory.deleted.restoreMessage',
        color: 'success',
        confirmKey: 'common.restore',
        action: () =>
          api.restore(row._id).pipe(takeUntilDestroyed(destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        toaster.show({
          icon: 'reload',
          message: transloco.translate(config.restoredToastKey),
          type: 'success',
        });
        store.revalidate();
      });
  };
}
