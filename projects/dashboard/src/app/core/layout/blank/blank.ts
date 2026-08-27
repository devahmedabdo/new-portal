import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Icon, Btn } from '@space-ui/ui';
import { Lang } from '../components/lang/lang';
import { Theme } from '../components/theme/theme';

@Component({
  selector: 'app-blank',
  imports: [RouterOutlet,Icon, Theme, Btn, Lang,  ],
  templateUrl: './blank.html',
  styleUrl: './blank.scss'
})
export class Blank {

}
