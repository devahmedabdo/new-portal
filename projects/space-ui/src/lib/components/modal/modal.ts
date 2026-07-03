import { FocusTrap, FocusTrapFactory } from '@angular/cdk/a11y';
import { OverlayRef, Overlay, OverlayConfig } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import {
  Component, computed, DestroyRef, ElementRef, HostListener,
  inject, input, output, signal, TemplateRef, viewChild, ViewContainerRef, ViewEncapsulation
} from '@angular/core';
import { Btn } from '../btn/btn';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgClass } from '@angular/common'; 
import { LayoutService } from '../../services/layout.service';
import { GLOBAL_ANIMATION_DURATION } from '../../animations/animations';
import { MODAL_CONFIG, ModalConfig } from './modal-config';

@Component({
  selector: 'sa-modal',
  imports: [Btn, NgClass,  ],
  templateUrl: './modal.html',
  styleUrls: ['./modal.scss', '../../animations/css/slide.css'],
  encapsulation: ViewEncapsulation.None,
})
export class Modal {

  //  service -------------
  private overlay = inject(Overlay)
  private view_container_ref = inject(ViewContainerRef)
  private focus_trap_factory = inject(FocusTrapFactory)
  destroy_ref = inject(DestroyRef);
  isRTL = inject(LayoutService).isRTL()

  private readonly _cfg = inject(MODAL_CONFIG, { optional: true }) as ModalConfig | undefined;
  //  inputs -------------
  header = input<boolean>(this._cfg?.header ?? true);
  footer_class = input<string>(this._cfg?.footer_class ?? '');
  center = input<boolean>(this._cfg?.center ?? false);
  side = input<boolean>(false);
  classes = input<string>(this._cfg?.classes ?? '')
  sa_width = input<number>(this._cfg?.sa_width ?? 600);
  has_backdrop = input<boolean>(this._cfg?.has_backdrop ?? true);
  static_backdrop = input<boolean>(this._cfg?.static_backdrop ?? false);
  close_with_esc = input<boolean>(this._cfg?.close_with_esc ?? true);

  on_open = output<any>()
  on_close = output<any>()
  backdrop_clicked = output<any>()

  data = signal<any>(null);
  animation_time = signal<number>(GLOBAL_ANIMATION_DURATION);
  visible = signal<boolean>(false);
  _classes = computed(() => {
    return ['sa-modal', this.classes(), this.side() ? 'side' : '']
  })



  content_ref = viewChild<ElementRef>('content',);
  overlay_template = viewChild<TemplateRef<any>>('overlayTemplate',);
  private overlay_ref!: OverlayRef;
  private focus_trap!: FocusTrap;






  @HostListener('window:popstate', ['$event'])
  onPopState(event: PopStateEvent) {
    if (this.visible()) {
      event.preventDefault();
      this.close();
    }
  }

  open(data?: any) {
    if (data) this.data.set(data)
    const conf = new OverlayConfig({
      hasBackdrop: this.has_backdrop(),
      backdropClass: 'sa-modal-backdrop',
      panelClass: this._classes(),
      scrollStrategy: this.overlay.scrollStrategies.block(),
      positionStrategy: this.overlay.position().global().centerHorizontally(),
    });
    if (this.center())
      conf.positionStrategy = this.overlay
        .position()
        .global()
        .centerHorizontally()
        .centerVertically();
    if (this.side()) {

      conf.positionStrategy = this.overlay
        .position()
        .global().end().top()
    }
    this.overlay_ref = this.overlay.create(conf);
    const modalPortal = new TemplatePortal(
      this.overlay_template()!,
      this.view_container_ref
    );
    this.visible.set(true);
    history.pushState({ modalOpen: true }, '');
    this.overlay_ref.attach(modalPortal);
    this.on_open.emit(true);
    this.focus_trap = this.focus_trap_factory.create(
      this.content_ref()?.nativeElement
    );
    this.content_ref()?.nativeElement.focus();
    this.overlay_ref.backdropClick().pipe(takeUntilDestroyed(this.destroy_ref)).subscribe((e) => {
      this.backdrop_clicked.emit(e);
      if (!this.static_backdrop()) {
        this.close();
      }
    })
    this.overlay_ref.keydownEvents().pipe(takeUntilDestroyed(this.destroy_ref)).subscribe((e) => {
      if (e.key == 'Escape' && this.close_with_esc()) {
        this.close();
      }
    })
  }
  close() {
    this.visible.set(false);
    this.overlay_ref?.backdropElement?.classList.remove(
      'cdk-overlay-backdrop-showing'
    );
    setTimeout(() => {
      this.overlay_ref.dispose();
      this.on_close.emit(true);
      this.data.set(null)
    }, this.animation_time());

  }

}