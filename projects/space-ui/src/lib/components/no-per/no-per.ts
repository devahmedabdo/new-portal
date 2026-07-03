import { Component, inject } from '@angular/core'; 
import { Icon } from '../icon/icon';
import { SA_PERMISSION_I18N } from '../../i18n/tokens/permissions';

@Component({
  selector: 'no-permissions',
  imports: [Icon],
  templateUrl: './no-per.html',
  styleUrl: './no-per.scss'
})
export class NoPer {
  lang = inject(SA_PERMISSION_I18N)
}
