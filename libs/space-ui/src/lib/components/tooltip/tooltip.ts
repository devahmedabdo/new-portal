import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import { Icon } from '../icon/icon';
import { CdkOverlayOrigin, CdkConnectedOverlay } from '@angular/cdk/overlay'; 
import { NgClass } from '@angular/common';
import { TooltipPositions, TooltipPosition } from './interfaces/tooltip';
import { TOOLTIP_CONFIG, TooltipConfig } from './tooltip-config';

@Component({
  selector: 'sa-tooltip',
  imports: [Icon, CdkOverlayOrigin, NgClass, CdkConnectedOverlay],
  templateUrl: './tooltip.html', 
  // styleUrl: '../../animations/css/up-down.css', 
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class Tooltip {
  private readonly destroyRef = inject(DestroyRef);
  private readonly _cfg = inject(TOOLTIP_CONFIG, { optional: true }) as TooltipConfig | undefined;
  // ── Inputs ────────────────────────────────────────────────
  text = input.required<string>();
  position = input<TooltipPosition>(this._cfg?.position || 'c');
  custom_trigger = input<boolean>(false);
  skip = input<boolean>(false);
  classes = input<string>(this._cfg?.classes || 'cursor-help');
  caretClass = computed(() => {
    switch (this.overlayX()) {
      case 'end': return 'end-4';
      case 'start': return 'start-4';
      case 'center': return 'left-1/2 -translate-x-1/2';
    }
  });
  // ── State (all signals) ───────────────────────────────────
  isOpen = signal(false);
  overlayX = signal<'start' | 'end' | 'center'>('center');

  // ── Private hover control ─────────────────────────────────
  private canOpen = true;
  private hoverTimeout: ReturnType<typeof setTimeout> | null = null;
  private canOpenTimeout: ReturnType<typeof setTimeout> | null = null;

  // ── Position map ──────────────────────────────────────────
  readonly positions: TooltipPositions = {
    c: [
      {
        // 1st choice: centered
        originX: 'center', originY: 'top',
        overlayX: 'center', overlayY: 'bottom',
        offsetY: -8
      },
      {
        // 2nd choice: if too close to right edge → align left
        originX: 'center', originY: 'top',
        overlayX: 'start', overlayY: 'bottom',
        offsetY: -8, offsetX: 8
      },
      {
        // 3rd choice: if too close to left edge → align right
        originX: 'center', originY: 'top',
        overlayX: 'end', overlayY: 'bottom',
        offsetY: -8, offsetX: 0
      }
    ],
    s: [
      {
        originX: 'center', originY: 'top',
        overlayX: 'start', overlayY: 'bottom',
        offsetY: -8, offsetX: 16
      },
      {
        // fallback to center if start doesn't fit
        originX: 'center', originY: 'top',
        overlayX: 'center', overlayY: 'bottom',
        offsetY: -8
      },
      {
        // fallback to end if neither fits
        originX: 'center', originY: 'top',
        overlayX: 'end', overlayY: 'bottom',
        offsetY: -8, offsetX: -16
      }
    ],
    e: [
      {
        originX: 'center', originY: 'top',
        overlayX: 'end', overlayY: 'bottom',
        offsetY: -8, offsetX: -16
      },
      {
        // fallback to center
        originX: 'center', originY: 'top',
        overlayX: 'center', overlayY: 'bottom',
        offsetY: -8
      },
      {
        // fallback to start
        originX: 'center', originY: 'top',
        overlayX: 'start', overlayY: 'bottom',
        offsetY: -8, offsetX: 16
      }
    ]
  };
  constructor() {
    // Clean up any pending timeouts when component is destroyed
    this.destroyRef.onDestroy(() => {
      this.clearAllTimeouts();
    });
  }

 
  // ── Hover handlers ────────────────────────────────────────
  onMouseEnter() {
    if (this.skip()) return;

    this.clearTimeout('canOpen');

    if (!this.canOpen) {
      this.canOpenTimeout = setTimeout(() => this.onMouseEnter(), 300);
      return;
    }

    this.clearTimeout('hover');
    this.isOpen.set(true);
  }

  onMouseLeave() {
    this.clearTimeout('canOpen');
    this.hoverTimeout = setTimeout(() => {
      this.isOpen.set(false);
      this.canOpen = false;
      setTimeout(() => { this.canOpen = true; }, 300);
    }, 150);
  }

  // ── Keyboard support (a11y) ───────────────────────────────
  onFocus() { this.onMouseEnter(); }
  onBlur() { this.onMouseLeave(); }

  // ── Helpers ───────────────────────────────────────────────
  private clearTimeout(which: 'hover' | 'canOpen') {
    if (which === 'hover' && this.hoverTimeout) {
      clearTimeout(this.hoverTimeout);
      this.hoverTimeout = null;
    }
    if (which === 'canOpen' && this.canOpenTimeout) {
      clearTimeout(this.canOpenTimeout);
      this.canOpenTimeout = null;
    }
  }
  onOverlayMouseEnter() {
    this.clearTimeout('hover'); // cancel the pending close
  }

  onOverlayMouseLeave() {
    this.onMouseLeave(); // same close logic as trigger
  }
  private clearAllTimeouts() {
    if (this.hoverTimeout) clearTimeout(this.hoverTimeout);
    if (this.canOpenTimeout) clearTimeout(this.canOpenTimeout);
  }
}