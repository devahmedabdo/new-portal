import { Component, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { Icon } from "../icon/icon";
import { Modal } from "../modal/modal";
import { LangPipe } from "../../pipes/lang-pipe";
import { Btn } from "../btn/btn";
import { SaControl } from "../sa-control/sa-control";
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { NgClass } from '@angular/common'; 

@Component({
  selector: 'app-search',
  imports: [Icon, Modal, LangPipe, Btn, NgClass, SaControl, TranslatePipe, FormsModule,  ],
  templateUrl: './search.html',
  styleUrl: './search.scss'
})
export class Search {
@ViewChild("searchKeyInput", { static: true }) input: any;
  @Input()  key: string = "";
  @Input() page: string = "";
  @Input() used: boolean = false
  @Output() cleared = new EventEmitter<any>();
  @Output() keyChange = new EventEmitter<string>();
  constructor() { }
  click(key: any) {
    this.keyChange.emit(key);
  }
  clear() {
    this.input.nativeElement.focus();
    if (this.used) {
      this.keyChange.emit('')
    } else {
      this.key = "";
    }
    this.cleared.emit();
  }
  pages: any = {
    customers: {
      ar: "يمكنك البحث عن العملاء باستخدام الحقول التالية: الاسم، البريد الإلكتروني، أو رقم الهاتف..",
      en: "You can search for customers using the following fields: Name, Email, or Phone Number.",
    },
    market_place: {
      ar: "يمكنك البحث عن التطبيقات باستخدام الاسم ..",
      en: "You can search for apps using Name ..",
    },
    modifiersItems: {
      ar: 'يمكنك البحث عن الاختيارات باستخدام الاسم ..',
      en: 'You can search for options using the name ..'
    },
    general: {
      ar: 'يمكنك البحث باستخدام الاسم ..',
      en: 'You can search using the name ..'
    },
  };
}
