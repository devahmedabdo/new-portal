import {
  Directive,
  ElementRef,
  inject,
  input,
  OnDestroy,
  signal,
  computed,
  DestroyRef,
  ViewContainerRef,
  ComponentRef,
  TemplateRef,
} from '@angular/core';
import { Overlay, OverlayRef, ConnectedPosition } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { TooltipContentComponent } from './tooltip-content.component';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { GLOBAL_ANIMATION_DURATION } from '../../../animations/animations';
import { LangService } from '@space-core-translate';

@Directive({
  // `saTooltipTemplate` alone is enough — a rich card has no text to pass.
  selector: '[saTooltip], [saTooltipTemplate]',
  standalone: true,
  host: {
    '(mouseenter)': 'onMouseEnter()',
    '(mouseleave)': 'onMouseLeave()',
    '(focus)': 'onMouseEnter()',
    '(blur)': 'onMouseLeave()',
    '[attr.tabindex]': '"0"',
  },
})
export class TooltipDirective implements OnDestroy {
  private readonly overlay = inject(Overlay);
  private readonly el = inject(ElementRef<HTMLElement>);
  private readonly vcr = inject(ViewContainerRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly lang = inject(LangService);

  // ── Inputs ────────────────────────────────────────────────
  /** Plain text (or simple HTML). Ignored when `saTooltipTemplate` is set. */
  saTooltip = input<string>('');
  /**
   * Rich content. The template owns its own padding and type scale, so a
   * hover card is not squeezed into the one-line text treatment.
   */
  saTooltipTemplate = input<TemplateRef<unknown> | null>(null);
  /** Context object handed to `saTooltipTemplate`. */
  saTooltipContext = input<unknown>(undefined);
  saTooltipPosition = input<'c' | 's' | 'e' | 'r'>('c');
  saTooltipSkip = input<boolean>(false);
  saTooltipDelay = input<number>(300);
  // ── State ─────────────────────────────────────────────────
  private overlayRef: OverlayRef | null = null;
  private componentRef: ComponentRef<TooltipContentComponent> | null = null;
  private overlayX = signal<'start' | 'end' | 'center'>('center');
  private openTimeout: ReturnType<typeof setTimeout> | null = null;
  private canOpen = true;
  private hoverTimeout: ReturnType<typeof setTimeout> | null = null;
  private canOpenTimeout: ReturnType<typeof setTimeout> | null = null;
  private overlayPosition = signal<{
    x: 'start' | 'end' | 'center';
    y: 'top' | 'center' | 'bottom';
  }>({ x: 'center', y: 'top' });
  // ── Caret ─────────────────────────────────────────────────
  private caretClass = computed(() => {
    const { x } = this.overlayPosition();

    if (this.saTooltipPosition() === 'r') {
      // let classes = top-1/2!  -translate-y-1/2 start-0 translate-x-1/2'

      return `top-1/2!  -translate-y-1/2 start-0  ${this.lang.isRtl() ? 'translate-x-1/2' : '-translate-x-1/2'}`;
      // return x === 'start'
      //   ? `end-full ${vertical} rotate-90` // tooltip sits to the right of the icon
      //   : `left-full ${vertical} -rotate-90`; // fallback: tooltip pushed to the left of icon
    }

    switch (x) {
      case 'end':
        return 'top-full end-4 -translate-y-1/2';
      case 'start':
        return 'top-full start-4 -translate-y-1/2';
      case 'center':
        return 'top-full left-1/2 -translate-y-1/2 -translate-x-1/2';
    }
  });

  // ── Position map ──────────────────────────────────────────
  private readonly positionMap: Record<
    'c' | 's' | 'e' | 'r',
    ConnectedPosition[]
  > = {
    c: [
      {
        originX: 'center',
        originY: 'top',
        overlayX: 'center',
        overlayY: 'bottom',
        offsetY: -8,
      },
      {
        originX: 'center',
        originY: 'top',
        overlayX: 'start',
        overlayY: 'bottom',
        offsetY: -8,
        offsetX: 16,
      },
      {
        originX: 'center',
        originY: 'top',
        overlayX: 'end',
        overlayY: 'bottom',
        offsetY: -8,
        offsetX: -16,
      },
    ],
    s: [
      {
        originX: 'center',
        originY: 'top',
        overlayX: 'start',
        overlayY: 'bottom',
        offsetY: -8,
        offsetX: 16,
      },
      {
        originX: 'center',
        originY: 'top',
        overlayX: 'center',
        overlayY: 'bottom',
        offsetY: -8,
      },
      {
        originX: 'center',
        originY: 'top',
        overlayX: 'end',
        overlayY: 'bottom',
        offsetY: -8,
        offsetX: -16,
      },
    ],
    e: [
      {
        originX: 'center',
        originY: 'top',
        overlayX: 'end',
        overlayY: 'bottom',
        offsetY: -8,
        offsetX: -16,
      },
      {
        originX: 'center',
        originY: 'top',
        overlayX: 'center',
        overlayY: 'bottom',
        offsetY: -8,
      },
      {
        originX: 'center',
        originY: 'top',
        overlayX: 'start',
        overlayY: 'bottom',
        offsetY: -8,
        offsetX: 16,
      },
    ],
    r: [
      {
        originX: 'end',
        originY: 'center',
        overlayX: 'start',
        overlayY: 'center',
        offsetX: 0,
      },
      {
        originX: 'start',
        originY: 'center',
        overlayX: 'end',
        overlayY: 'center',
        offsetX: -8,
      },
    ],
  };

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.clearAllTimeouts();
      this.destroyOverlay();
    });
  }
  ngOnDestroy(): void {
    this.clearAllTimeouts();
    this.destroyOverlay();
    // throw new Error('Method not implemented.');
  }

  // ── Hover handlers ────────────────────────────────────────
  onMouseEnter() {
    if (this.saTooltipSkip()) return;
    // Nothing to show — do not open an empty bubble.
    if (!this.saTooltip() && !this.saTooltipTemplate()) return;
    this.clearTimeoutRef('canOpen');

    if (!this.canOpen) {
      this.canOpenTimeout = setTimeout(
        () => this.onMouseEnter(),
        GLOBAL_ANIMATION_DURATION,
      );
      return;
    }

    this.clearTimeoutRef('hover');
    this.clearTimeoutRef('openDelay');

    this.openTimeout = setTimeout(() => {
      this.open();
    }, this.saTooltipDelay());
  }

  onMouseLeave() {
    this.clearTimeoutRef('canOpen');
    this.clearTimeoutRef('openDelay');

    this.hoverTimeout = setTimeout(() => {
      this.close();
      this.canOpen = false;
      setTimeout(() => {
        this.canOpen = true;
      }, GLOBAL_ANIMATION_DURATION);
    }, 150);
  }
  // ── Overlay lifecycle ─────────────────────────────────────
  private open() {
    // Always destroy and recreate
    this.destroyOverlay();

    const positionStrategy = this.overlay
      .position()
      .flexibleConnectedTo(this.el)
      .withPositions(this.positionMap[this.saTooltipPosition()])
      .withPush(true);

    positionStrategy.positionChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((change) => {
        this.overlayPosition.set({
          x: change.connectionPair.overlayX,
          y: change.connectionPair.overlayY,
        });
        this.updateComponentInputs();
      });

    this.overlayRef = this.overlay.create({
      positionStrategy,
      scrollStrategy: this.overlay.scrollStrategies.reposition(),
    });

    const portal = new ComponentPortal(TooltipContentComponent, this.vcr);
    this.componentRef = this.overlayRef.attach(portal);

    this.componentRef.instance.mouseenter.subscribe(() =>
      this.clearTimeoutRef('hover'),
    );
    this.componentRef.instance.mouseleave.subscribe(() => this.onMouseLeave());

    this.updateComponentInputs();
  }

  private close() {
    if (!this.componentRef) return;

    const host = this.componentRef.location.nativeElement as HTMLElement;
    const tooltip = host.firstElementChild as HTMLElement;

    if (!tooltip) {
      this.destroyOverlay();
      return;
    }

    // force the leave animation manually
    tooltip.classList.remove('d-enter');
    tooltip.classList.add('d-leave');

    tooltip.addEventListener(
      'animationend',
      () => {
        this.destroyOverlay();
      },
      { once: true },
    );
  }
  private destroyOverlay() {
    this.overlayRef?.dispose();
    this.overlayRef = null;
    this.componentRef = null;
  }

  // Update the content component inputs reactively
  private updateComponentInputs() {
    if (!this.componentRef) return;
    this.componentRef.setInput('text', this.saTooltip());
    this.componentRef.setInput('template', this.saTooltipTemplate());
    this.componentRef.setInput('context', this.saTooltipContext());
    this.componentRef.setInput('caretClass', this.caretClass());
  }

  private clearTimeoutRef(which: 'hover' | 'canOpen' | 'openDelay') {
    if (which === 'hover' && this.hoverTimeout) {
      clearTimeout(this.hoverTimeout);
      this.hoverTimeout = null;
    }
    if (which === 'canOpen' && this.canOpenTimeout) {
      clearTimeout(this.canOpenTimeout);
      this.canOpenTimeout = null;
    }
    if (which === 'openDelay' && this.openTimeout) {
      clearTimeout(this.openTimeout);
      this.openTimeout = null;
    }
  }

  private clearAllTimeouts() {
    if (this.hoverTimeout) clearTimeout(this.hoverTimeout);
    if (this.canOpenTimeout) clearTimeout(this.canOpenTimeout);
    if (this.openTimeout) clearTimeout(this.openTimeout);
  }
}
