import { Component, input, } from '@angular/core';

@Component({
  selector: 'sa-option',
  imports: [],
  templateUrl: './option.html',
  styleUrl: './option.scss'
})
export class Option {
  label = input<string>();
  hint = input<string>();
  value = input<any>();
  obj = input<any>();
  disabled = input<boolean>(false);
  classes = input<string>('')
  deleted = input<boolean>(false);
  group_title = input<boolean>(false);
}
