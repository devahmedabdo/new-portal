import { Component, input } from '@angular/core';
import { NgStyle } from '@angular/common';
import { Icon } from '../icon/icon';
import { Badge } from '../badge/badge';

@Component({
  selector: 'sa-alert',
  imports: [NgStyle,Icon],
  templateUrl: './alert.html',
  styleUrl: './alert.scss'
})
export class Alert extends Badge {
 
}
