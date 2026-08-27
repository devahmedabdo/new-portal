import { Component } from '@angular/core';
import { Icon } from '../icon/icon';
import { Badge } from '../badge/badge';
import { Tone } from '../tone/tone';

/**
 * Same colour contract as <sa-badge> — it is the same <sa-tone> underneath —
 * laid out as a block with room for a multi-line message.
 */
@Component({
  selector: 'sa-alert',
  imports: [Tone, Icon],
  templateUrl: './alert.html',
  styleUrl: './alert.scss'
})
export class Alert extends Badge {
}
