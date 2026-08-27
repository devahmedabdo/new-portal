import { Component, inject, input } from '@angular/core'; 
import { Icon } from '../icon/icon';
import { HttpErrorResponse } from '@angular/common/http';
import { SA_GENERAL_I18N } from '../../i18n/tokens/general';

@Component({
  selector: 'error',
  imports: [  Icon],

  templateUrl: './error.html',
  styleUrl: './error.scss'
})
export class Error {
  error = input.required<HttpErrorResponse>()
  lang = inject(SA_GENERAL_I18N)
  classes = input<string>("");
}
