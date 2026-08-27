import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import { ChangeDetectorRef, Component, inject, input, output, signal } from '@angular/core';
import { OverlayService } from '../../services/overlay.service';
import { GLOBAL_ANIMATION_DURATION } from '../../animations/animations';
import { POPUP_CONFIG, PopupConfig } from './popup-config';

@Component({
  selector: 'sa-popup',
  imports: [CdkOverlayOrigin, CdkConnectedOverlay],
  templateUrl: './popup.html',
  styleUrls: ['./popup.scss'],
})
export class Popup {
  private readonly _config = inject(POPUP_CONFIG, { optional: true }) as
    | PopupConfig
    | undefined;

  overlay_s = inject(OverlayService);

  trigger = input<any>();

  width = input<number>(this._config?.width || 250);
  height = input<number>();
  classes = input<string>(this._config?.classes || '');
  title = input<string>();
  position = input<'horizontal_r' | 'horizontal_l' | 'vertical'>('vertical');
  header_class = input<string>(this._config?.header_class || 'w-fit');
  backdrop_class = input<string>(
    this._config?.backdrop_class || 'popup-backdrop-class',
  );
  has_backdrop = input<boolean>(
    this._config?.has_backdrop !== undefined ? this._config.has_backdrop : true,
  );
  outside_click = input<boolean>(
    this._config?.outside_click !== undefined
      ? this._config.outside_click
      : true,
  );
  auto_close = input<boolean>(
    this._config?.auto_close !== undefined ? this._config.auto_close : true,
  );

  mouseenterd = output<boolean>();
  mouseleaved = output<boolean>();
  closed = output<boolean>();
cdr = inject(ChangeDetectorRef)
  canReopen = signal(true);

  onAnimationEnd() {
    console.log('anmation end')
    this.canReopen.set(true);
  }
  positions: any = this.overlay_s.positions;

  protected isOpen = signal(false);
  close() {
    this.isOpen.set(false);
    this.closed.emit(this.isOpen());
    // this._overlayRef?.detach(); 
  }
  open() {
    if (!this.canReopen()) {
      setTimeout(() => {
        this.open();
      }, GLOBAL_ANIMATION_DURATION);
      return;
    }
    this.isOpen.set(true);
  }
  overlayOutsideClick(event: any) {
    let isBackDrop = event.target.classList.contains(this.backdrop_class()); //  to prevent close if bakdrop for summenu
    if (this.outside_click() && isBackDrop) {
      this.close();
    }
  }
}
