import { ConnectedPosition } from "@angular/cdk/overlay";
import { Injectable } from "@angular/core";
export interface Positions {
  horizontal_l: ConnectedPosition[];
  horizontal_r: ConnectedPosition[];
  vertical: ConnectedPosition[];
}
@Injectable({
  providedIn: "root",
})
export class OverlayService {


  positions: Positions = {
    horizontal_r: [
      {
        originX: 'center',
        originY: 'bottom',
        overlayX: 'center',
        overlayY: 'bottom',
        offsetY: -10
      },
      {
        originX: 'center',
        originY: 'bottom',
        overlayX: 'center',
        overlayY: 'top',
        offsetY: 10
      },
    ],
    horizontal_l: [
      {
        originX: 'end',
        originY: 'center',
        overlayX: 'start',
        overlayY: 'center',
        offsetX: 10
      },
      {
        originX: 'start',
        originY: 'center',
        overlayX: 'end',
        overlayY: 'center',
        offsetX: -10
      }
    ],
    vertical: [
      {
        originX: 'center',
        originY: 'bottom',
        overlayX: 'center',
        overlayY: 'top',
        offsetY: 10
      },
      {
        originX: 'center',
        originY: 'bottom',
        overlayX: 'center',
        overlayY: 'bottom',
        offsetY: -10
      },
    ]
  }
}
