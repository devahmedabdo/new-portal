import { Component, input } from '@angular/core';
import { Tooltip} from '../../../tooltip/tooltip';
import { TooltipPosition } from '../../../tooltip/interfaces/tooltip';

@Component({
  selector: 'control-label',
  imports: [Tooltip],
  templateUrl: './control-label.html', 
})
export class ControlLabel {
  label = input<string>()
  hint = input<string>()
  for = input<string>()
  required = input<boolean>(false)
  tooltip = input<string>()
  tooltip_position = input<TooltipPosition>('c')
}
