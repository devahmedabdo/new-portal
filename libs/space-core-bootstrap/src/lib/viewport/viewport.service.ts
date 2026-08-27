import {
  Injectable,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { fromEvent } from 'rxjs';
import { auditTime, startWith } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

export type Breakpoint = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type Orientation = 'portrait' | 'landscape';

@Injectable()
export class ViewportService {
  private readonly destroyRef = inject(DestroyRef);

  private readonly mobileDevice = this.detectMobileDevice();

  readonly width = signal(window.innerWidth);
  readonly height = signal(window.innerHeight);

  readonly devicePixelRatio = signal(window.devicePixelRatio || 1);

  readonly isMobile = computed(() =>
    this.mobileDevice || this.width() < 769
  );

  readonly isTablet = computed(() =>
    this.width() >= 769 && this.width() < 1024
  );

  readonly isDesktop = computed(() =>
    this.width() >= 1024
  );

  readonly isCompact = computed(() =>
    this.isMobile() || this.isTablet()
  );

  readonly breakpoint = computed<Breakpoint>(() => {
    const w = this.width();

    if (w < 640) return 'xs';
    if (w < 768) return 'sm';
    if (w < 1024) return 'md';
    if (w < 1280) return 'lg';

    return 'xl';
  });

  readonly orientation = computed<Orientation>(() =>
    this.width() > this.height()
      ? 'landscape'
      : 'portrait'
  );

  readonly isTouch = computed(() =>
    'ontouchstart' in window || navigator.maxTouchPoints > 0
  );

  readonly prefersDarkMode = signal(
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  readonly prefersReducedMotion = signal(
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  constructor() {
    fromEvent(window, 'resize')
      .pipe(
        startWith(null),
        auditTime(50),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => this.updateViewport());

    window
      .matchMedia('(prefers-color-scheme: dark)')
      .addEventListener('change', e =>
        this.prefersDarkMode.set(e.matches)
      );

    window
      .matchMedia('(prefers-reduced-motion: reduce)')
      .addEventListener('change', e =>
        this.prefersReducedMotion.set(e.matches)
      );
  }

  private updateViewport(): void {
    this.width.set(window.innerWidth);
    this.height.set(window.innerHeight);
    this.devicePixelRatio.set(window.devicePixelRatio || 1);
  }

  private detectMobileDevice(): boolean {
    const ua = navigator.userAgent || '';

    const isMobileUA =
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobi/i.test(
        ua
      );

    const isTouchDevice =
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 1;

    const isMacOS =
      /Macintosh|Mac OS X/.test(ua);

    const isStandaloneMacPWA =
      isMacOS &&
      window.matchMedia('(display-mode: standalone)').matches;

    return isMobileUA &&
      isTouchDevice &&
      !isStandaloneMacPWA;
  }
}