import { ChangeDetectionStrategy, Component, OnDestroy, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Btn, ToastService, TooltipDirective } from '@space-ui/ui';

/** How long one code stays valid, and so how often the display has to redraw. */
const TICK_MS = 60_000;

/**
 * The support PIN the client apps accept for a privileged action.
 *
 * Both sides derive it from the same thing — the current UTC minute — so no
 * code is exchanged and none is stored. It is a shared-clock scheme rather
 * than a secret one: anyone who knows the formula can produce today's code, so
 * it gates convenience, not access.
 *
 * The legacy recomputed only on click, which meant the number on screen went
 * stale the minute after it rendered while the copied value stayed correct.
 * This ticks, so what you read is what you get.
 */
@Component({
  selector: 'app-version-pin',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Btn, TooltipDirective],
  template: `
    <ng-container *transloco="let t">
      <sa-btn
        icon="copy"
        variant="edge"
        [saTooltip]="t('hd.settings.versions.pinHint')"
        (clicked)="copy()"
      >
        <span class="font-mono tracking-widest">{{ pin() }}</span>
      </sa-btn>
    </ng-container>
  `,
})
export class VersionPin implements OnDestroy {
  protected readonly pin = signal(currentPin());

  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly timer = setInterval(() => this.pin.set(currentPin()), TICK_MS);

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  protected async copy(): Promise<void> {
    // Recomputed at the moment of copying: the tick could be up to a minute
    // away, and a code that expires in transit is worse than no code.
    const pin = currentPin();
    this.pin.set(pin);

    try {
      await navigator.clipboard.writeText(pin);
    } catch {
      // Denied permission, or an insecure context. The code is on screen and
      // can be typed, so say nothing rather than claim a copy that did not
      // happen.
      return;
    }

    this.toaster.show({
      message: this.transloco.translate('hd.settings.versions.pinCopied'),
      icon: 'copy',
      type: 'success',
    });
  }
}

/**
 * Minutes since the epoch, truncated to five digits, with the middle digit
 * bumped by one.
 *
 * The bump is the whole of the obfuscation and it is reproduced exactly — the
 * apps validate against this arithmetic, so "tidying" it would lock everyone
 * out.
 */
export function currentPin(now: Date = new Date()): string {
  const minutes = Math.floor(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      now.getUTCHours(),
      now.getUTCMinutes(),
    ) / 60_000,
  );

  const padded = String(minutes % 100_000).padStart(5, '0');
  const middle = Math.floor(padded.length / 2);
  const bumped = (Number(padded[middle]) + 1) % 10;

  return padded.slice(0, middle) + bumped + padded.slice(middle + 1);
}
