import { inject, Injectable } from '@angular/core';
import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { ToastContainer } from '../container/toast-container';
import { ToastOption, } from '../interfaces/toast';
import { MiniToastContainer } from '../container/mini-toast-container';

@Injectable({ providedIn: 'root' })
export class ToastService {
  private overlayRef?: OverlayRef;
  private container?: ToastContainer;
  private overlay = inject(Overlay);
  private getContainer(mini: boolean = false): ToastContainer {
    if (!this.overlayRef) {
      this.overlayRef = this.overlay.create({
        positionStrategy:mini ?  this.overlay.position().global().bottom('24px').centerHorizontally() : this.overlay.position().global().top('16px').end('16px'),
        hasBackdrop: false
      });
      const portal = new ComponentPortal(mini ? MiniToastContainer : ToastContainer);
      const ref = this.overlayRef.attach(portal);
      this.container = ref.instance;
    }
    return this.container!;
  }
  show(opt: ToastOption = { duration: 5000, type: 'success', message: '' }) {
    const container = this.getContainer(opt.mini);
    const id = Math.random();
    setTimeout(() => {
      container.addToast({ id, ...opt });
    }, 1);
  }
}