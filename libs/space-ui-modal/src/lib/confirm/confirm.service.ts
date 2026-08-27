import { DIALOG_DATA, Dialog, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injectable,
  inject,
  signal,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Btn, Color, Icon, Tone } from '@space-ui/ui';
import { Observable, defaultIfEmpty, firstValueFrom, from } from 'rxjs';
import { closeWithMotion, ModalShell } from '../modal-shell';

export interface ConfirmOptions {
  titleKey: string;
  messageKey: string;
  color: Color;
  confirmKey?: string;
  /** Overrides the icon the colour would otherwise pick. */
  icon?: string;
  /**
   * The work the confirmation is gating.
   *
   * Hand it over rather than running it after `ask()` resolves, and the dialog
   * owns the wait: the confirm button spins, both buttons stop responding, and
   * it closes only once the work is done. Run it yourself and the dialog is
   * gone before the request even starts, which is why deleting used to look
   * like nothing had happened until the list refreshed.
   *
   * A failure leaves the dialog open — the error is already on screen from the
   * interceptor, and the user can retry or back out.
   */
  action?: () => Observable<unknown> | Promise<unknown>;
}

/**
 * What each colour means, drawn.
 *
 * The dialog used to show a trash can whatever it was asking, so approving a
 * subscription looked like deleting one. The icon is the first thing read in a
 * confirm, and it has to agree with the button underneath it.
 */
const CONFIRM_ICONS: Record<Color, string> = {
  error: 'delete',
  warning: 'triangle-info',
  success: 'badge-check',
  primary: 'circle-info',
  secondary: 'circle-info',
  neutral: 'circle-info',
};

@Component({
  imports: [TranslocoDirective, ModalShell, Icon, Btn, Tone],
  template: `
    <sa-modal-shell *transloco="let t" [header]="false">
      <sa-tone
        [color]="data.color"
        classes="mb-5 flex h-12 w-12 items-center justify-center rounded-xl"
      >
        <sa-icon [icon]="icon" [size]="22"></sa-icon>
      </sa-tone>
      <h2 class="text-[15px] font-semibold text-ink">
        {{ t(data.titleKey) }}
      </h2>
      <p class="mt-1.5 text-[13.5px] leading-relaxed text-ink-secondary">
        {{ t(data.messageKey) }}
      </p>

      <div modalFooter class="flex gap-2">
        <sa-btn [disabled]="running()" (clicked)="choose(false)">
          {{ t('confirm.back') }}
        </sa-btn>
        <sa-btn
          [color]="data.color"
          variant="primary"
          [loading]="running()"
          (clicked)="choose(true)"
        >
          {{ t(data.confirmKey ?? 'confirm.confirm') }}
        </sa-btn>
      </div>
    </sa-modal-shell>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfirmModal {
  protected readonly data = inject<ConfirmOptions>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
  private readonly host = inject(ElementRef<HTMLElement>);

  protected readonly running = signal(false);

  protected get icon(): string {
    return this.data.icon ?? CONFIRM_ICONS[this.data.color] ?? 'circle-info';
  }

  /**
   * Same exit motion + backdrop handling as every other modal — no duplicate
   * logic. When the caller handed over an `action`, the dialog stays up and
   * spinning until that work settles.
   */
  protected async choose(result: boolean): Promise<void> {
    if (this.running()) return;

    const action = this.data.action;
    if (!result || !action) {
      closeWithMotion(this.dialogRef, this.host.nativeElement, result);
      return;
    }

    this.running.set(true);

    try {
      // `defaultIfEmpty` because a DELETE answering 204 completes without ever
      // emitting, and awaiting that on its own would throw.
      await firstValueFrom(from(action()).pipe(defaultIfEmpty(null)));
      closeWithMotion(this.dialogRef, this.host.nativeElement, true);
    } catch {
      // The error interceptor has already reported it; keeping the dialog open
      // leaves the user somewhere to retry from.
      this.running.set(false);
    }
  }
}

/** Confirmation gate for an action worth a second look — destructive or not. */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  private readonly dialog = inject(Dialog);

  async ask(options: ConfirmOptions): Promise<boolean> {
    const ref = this.dialog.open<boolean>(ConfirmModal, { data: options });
    return (await firstValueFrom(ref.closed)) === true;
  }
}
