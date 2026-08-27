// import {  } from './../../../../../../libs/space-ui-modal/src/lib/modal-service';
import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  MODAL_DIRTY_SOURCE,
  provideModal,
  ModalShell,
  injectModalHost,
  ModalService,
  openModal,
} from '@space-ui/modal';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormsModule,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
// import { Modal } from '@space-ui/ui';
import { throwError, delay, of } from 'rxjs';
import { FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import {
  Btn,
  Column,
  MenuItem,
  Option,
  Popup,
  Icon,
  Table,
  Tooltip,
  TooltipDirective,
  ToastService,
} from '@space-ui/ui';
export interface NoteModalData {
  value: string; // 'new' أو id رقم كنص
}
interface Note {
  id: string;
  title: string;
  body: string;
}
interface EditableItem {
  id: string;
  name: string;
  icon?: string;
  link?: string;
  hidden: boolean;
  isCustom?: boolean;
  editingName?: boolean; // inline-edit toggle
  submenu?: EditableItem[];
}
interface EditableSection {
  id: string;
  name: string;
  items: EditableItem[];
}

const AVAILABLE_ICONS = [
  'dashboard', 'products', 'marketplace', 'orders', 'settings',
  'chart', 'users', 'tag', 'folder', 'link', 'star', 'bell',
];
import { computed } from '@angular/core';
import { NgClass } from '@angular/common';
import {
  CdkDrag,
  CdkDragDrop,
  CdkDropList,
  CdkDropListGroup,
  moveItemInArray,
} from '@angular/cdk/drag-drop';
import { SidebarServices } from '../../core/layout/dashboard/components/sidebar/services/sidebar';
import { SidebarConfigService } from '../../core/layout/dashboard/components/sidebar/services/sidebar-config.service';
import { CustomSidebarItem, CustomSidebarSection, ResolvedSidebarLink } from '../../core/layout/dashboard/components/sidebar/interfaces/sidebar.interface';
import { LocalizedPipe } from '@space-core-translate';

// شكل محلي بنشتغل بيه جوه الصفحة بس (فيه hidden فعلي بدل enabled المحسوبة)
interface EditableItem {
  id: string;
  name: string;
  icon?: string;
  hidden: boolean;
  submenu?: EditableItem[];
}
interface EditableSection {
  id: string;
  name: string;
  items: EditableItem[];
}
/** يمثّل استدعاء API — بيرجّع بيانات وهمية بعد نص ثانية، أو error لو الـ id = '99' (لتجربة حالة error). */
function fakeLoad(id: string) {
  if (id === '99')
    return throwError(() => new Error('not found')).pipe(delay(500));
  return of({ id, title: `ملاحظة رقم ${id}`, body: 'محتوى تجريبي...' }).pipe(
    delay(500),
  );
}
function fakeSave(_value: unknown) {
  return of({ ok: true }).pipe(delay(700));
}
 
@Component({
  selector: 'app-test',
  // imports: [TooltipDirective, Tooltip, Popup, MenuItem, Btn, Select, Option],
  templateUrl: './test.html',
  styleUrl: './test.scss',
  imports: [NgClass,Btn, FormsModule,Icon,CdkDropListGroup,LocalizedPipe, CdkDropList, Table,Column, CdkDrag],
   
})
export class IconViewer {

  toastService = inject(ToastService)
    copyIconName(iconName: string) {
    navigator.clipboard.writeText(iconName).then(() => {
      // Optional: Show a toast notification
      console.log(`Copied: ${iconName}`);
      this.toastService.show({
        mini:true,
        message:'تم النسخ بنجاح'
      })
      // You can add a visual feedback here
      // For example, using a toast service or changing the element's style temporarily
    }).catch(err => {
      console.error('Failed to copy: ', err);
    });
  }
  icons = [
  "retm",
  "sun",
  "moon",
  "lang",
  "bell",
  "reload",
  "logout",
  "menu",
  "unpinned-sidebar",
  "dashboard",
  "products",
  "inventory",
  "reports",
  "expenses",
  "customers",
  "gift-cards",
  "marketplace",
  "orders",
  "settings",
  "down",
  "right",
  "left",
  "left-arrow",
  "right-arrow",
  "up-arrow",
  "left-double",
  "reversed-arrow",
  "dot",
  "plus",
  "info",
  "calender",
  "eye",
  "eye-slash",
  "x",
  "question",
  "print",
  "search",
  "trash",
  "check",
  "download",
  "bulk-add",
  "upload",
  "save",
  "facebook",
  "call",
  "phone",
  "email",
  "astronut",
  "home",
  "user",
  "password",
  "lock-key",
  "service-code",
  "filter",
  "percent",
  "h-bullet",
  "undo-delete",
  "delete",
  "edit",
  "link",
  "unlink",
  "suppliers",
  "logs",
  "users",
  "taxes",
  "roles",
  "financial-accounts",
  "clock",
  "doctor",
  "circle-info",
  "circle-warning",
  "circle-error",
  "circle-check"
]
}