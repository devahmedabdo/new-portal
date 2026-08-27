import { Dialog, DialogConfig, DialogRef } from "@angular/cdk/dialog";
import { Overlay } from "@angular/cdk/overlay";
import { ComponentType } from "@angular/cdk/portal";
import { Injectable } from "@angular/core";
import { ModalVariant, MODAL_VARIANT_PANE_CLASS, MODAL_BACKDROP_NAME } from "./modal-shell";

@Injectable({ providedIn: 'root' })
export class ModalService {
  constructor(
    private dialog: Dialog,
    private overlay: Overlay
  ) {}

  open<T, D, R>(
    component: ComponentType<T>,
    config?: DialogConfig<D, DialogRef<R, T>>,
    variant: ModalVariant = 'center',
  ): DialogRef<R, T> {

    const positionStrategy =
      variant === 'top'
        ? this.overlay.position()
            .global()
            .centerHorizontally()
            .top('24px')
        : undefined;

    return this.dialog.open(component, {
      ...config,
      positionStrategy,
      panelClass: this.mergePanelClass(
        MODAL_VARIANT_PANE_CLASS[variant],
        config?.panelClass,
      ),
      backdropClass: MODAL_BACKDROP_NAME,
    });
  }
  
  mergePanelClass(
  base: string | undefined,
  extra: DialogConfig['panelClass'],
): string[] {
  const extras = extra ? (Array.isArray(extra) ? extra : [extra]) : [];
  return base ? [base, ...extras] : extras;
}

}