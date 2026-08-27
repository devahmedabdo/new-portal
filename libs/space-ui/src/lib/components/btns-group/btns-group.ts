import { Component, input, ViewEncapsulation } from '@angular/core'; 

@Component({
  selector: 'sa-btns-group',
  standalone: true, 
  templateUrl: './btns-group.html',
  styleUrl: './btns-group.scss',
  encapsulation:ViewEncapsulation.None
})
export class BtnsGroup { 
classes=input<string>('w-fit')
}
