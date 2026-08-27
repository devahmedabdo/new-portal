import { inject, Injectable } from '@angular/core';
import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { ToastContainer } from '../container/toast-container';
import { ToastOption, } from '../interfaces/toast';
import { MiniToastContainer } from '../container/mini-toast-container';

/** Anything that can hold toasts — the corner stack or the mini one. */
type Container = ToastContainer | MiniToastContainer;

@Injectable({ providedIn: 'root' })
export class ToastService {
  private overlay = inject(Overlay);

  /**
   * One overlay per kind, not one overall.
   *
   * The two kinds live in different places — the full stack top-end, the mini
   * one bottom-centre — and are different components. Caching a single overlay
   * meant whichever kind was shown first won for the rest of the session, so a
   * `mini` toast raised after any normal one came out full-size in the corner.
   */
  private readonly containers = new Map<'full' | 'mini', Container>();
  private readonly overlays = new Map<'full' | 'mini', OverlayRef>();

  private getContainer(mini: boolean = false): Container {
    const kind = mini ? 'mini' : 'full';
    const existing = this.containers.get(kind);
    if (existing) return existing;

    const overlayRef = this.overlay.create({
      positionStrategy: mini
        ? this.overlay.position().global().bottom('24px').centerHorizontally()
        : this.overlay.position().global().top('16px').end('16px'),
      hasBackdrop: false
    });
    const portal = new ComponentPortal(mini ? MiniToastContainer : ToastContainer);
    const ref = overlayRef.attach(portal);
    ref.changeDetectorRef.detectChanges();

    this.overlays.set(kind, overlayRef);
    this.containers.set(kind, ref.instance);
    return ref.instance;
  }

  show(opt: ToastOption = { duration: 5000, type: 'success', message: '' }) {
    const container = this.getContainer(opt.mini);
    const id = Math.random();
    container.addToast({ id, ...opt });
  }
}
