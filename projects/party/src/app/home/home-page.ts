import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { Alert, Btn, Card, Icon, SaControl } from '@space/ui';
import { map } from 'rxjs';

import { Identity } from '../core/identity';
import { PartyApi } from '../party/party.api';
import { normalizeRoomCode } from '../party/sync';

/**
 * Open a room or join one. Both need a name — it is what the others see in
 * the room — and it is remembered on this device, so it is asked once.
 *
 * Arrived from "Find a video" with `?video=` and no room yet: the room opened
 * here starts with that video loaded.
 */
@Component({
  selector: 'app-home-page',
  templateUrl: './home-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, RouterLink, Alert, Btn, Card, Icon, SaControl],
})
export class HomePage {
  private readonly api = inject(PartyApi);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly identity = inject(Identity);

  protected readonly video = toSignal(this.route.queryParamMap.pipe(map((params) => params.get('video'))), {
    initialValue: this.route.snapshot.queryParamMap.get('video'),
  });

  protected name = this.identity.name();
  protected roomName = '';
  protected code = '';

  protected readonly creating = signal(false);
  protected readonly nameMissing = signal(false);
  protected readonly codeInvalid = signal(false);
  protected readonly error = signal<string | null>(null);

  /** The name both actions need, kept for next time — or false, with the field marked. */
  private takeName(): boolean {
    const name = this.name.trim();
    this.nameMissing.set(!name);
    if (name) this.identity.setName(name);
    return !!name;
  }

  protected create(): void {
    this.error.set(null);
    if (!this.takeName() || this.creating()) return;
    this.creating.set(true);
    this.api.createRoom(this.identity.name(), this.roomName.trim() || undefined).subscribe({
      next: (room) => {
        this.creating.set(false);
        const video = this.video();
        void this.router.navigate(['/room', room.code], video ? { queryParams: { load: video } } : {});
      },
      error: (error: unknown) => {
        this.creating.set(false);
        this.error.set(error instanceof ApiError ? error.message : null);
      },
    });
  }

  protected join(): void {
    this.error.set(null);
    const code = normalizeRoomCode(this.code);
    this.codeInvalid.set(!code);
    if (!this.takeName() || !code) return;
    void this.router.navigate(['/room', code]);
  }
}
