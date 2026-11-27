import { inject, Injectable } from '@angular/core';
import { ModalService } from '@space/ui-modal';

import { newestPublished, ReleaseNotesApi } from './release-notes';
import { WhatsNewModal } from './whats-new-modal';

/**
 * Opens "what's new" once, when there is something this user has not been
 * shown — asked once per page load, from the signed-in shell.
 *
 * Seen is marked when the window CLOSES, however it closes (the button, the
 * backdrop, Escape, "all updates"): it was on the screen. And it is marked up to
 * the newest note it showed, never "now", so one published while it was open
 * still opens next time. A failure to ask is silent: the notes are also in the
 * bell and on the Updates page, and nothing here may stand between a user and
 * their work.
 */
@Injectable({ providedIn: 'root' })
export class WhatsNewService {
  private readonly api = inject(ReleaseNotesApi);
  private readonly modal = inject(ModalService);
  private asked = false;

  check(): void {
    if (this.asked) return;
    this.asked = true;
    this.api.unseen().subscribe({
      next: (notes) => {
        if (!notes?.length) return;
        const upTo = newestPublished(notes);
        const ref = this.modal.open(WhatsNewModal, { data: { notes } }, 'top');
        ref.closed.subscribe(() => {
          if (upTo) this.api.markSeen(upTo).subscribe({ error: () => undefined });
        });
      },
      error: () => undefined,
    });
  }
}
