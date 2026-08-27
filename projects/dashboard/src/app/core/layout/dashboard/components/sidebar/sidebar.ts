import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  inject,
  input,
  OnInit,
  Output,
  signal,
  ɵAcxChangeDetectionStrategy,
} from '@angular/core';
import {
  ActivatedRoute,
  NavigationEnd,
  OnSameUrlNavigation,
  Router,
  RouterLink,
  RouterLinkActive,
  UrlSegment,
} from '@angular/router';
import { NgClass } from '@angular/common';

import { SidebarServices } from './services/sidebar';

import { toSignal } from '@angular/core/rxjs-interop';
import { map, filter, startWith } from 'rxjs/operators';
import { Merchant } from '../../../components/merchant/merchant';
import { UserActions } from '../../../components/user-actions/user-actions';
import {
  Icon,
  LangPipe,
  TooltipDirective,
  Btn,
  Popup,
  MenuItem,
} from '@space-ui/ui';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService, LocalizedPipe } from '@space-core-translate';
import { ViewportService } from '@space-core-bootstrap';
import { SidebarLink } from './interfaces/sidebar.interface';

@Component({
  selector: 'sidebar',
  imports: [
    RouterLink,
    NgClass,
    TranslocoDirective,
    Icon,
    RouterLinkActive,
    LangPipe,
    Merchant,
    UserActions,
    Btn,
    Popup,
    MenuItem,
    TooltipDirective, LocalizedPipe
  ],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.scss',
})
export class Sidebar {
  active_classes: string[] = [
    '!text-success-500',
    '!bg-success-50',
    'dark:!text-on-brand',
    'dark:!bg-success-500',
  ];
  active_classes_str: string = this.active_classes.join(' ');
  sidebar_s = inject(SidebarServices);
  router = inject(Router);
  viewport_s = inject(ViewportService);
  lang_s = inject(LangService);
  pinned = this.sidebar_s.pinned;
  isMobile = this.viewport_s.isMobile;
  rtl = this.lang_s.isRtl;
  show = signal<boolean>(false);


  pin(pin: boolean) {
    if (pin) {
      localStorage.setItem('pinned', 'true');
    } else {
      localStorage.removeItem('pinned');
    }
    this.sidebar_s.pinned.set(pin);
  }
  opened = signal<string>('');
  open(menu: SidebarLink, event?: Event) {
    if (menu.submenu?.length) {
      this.opened() == menu.name.en
        ? this.opened.set('')
        : this.opened.set(menu.name.en);
    } else {
      event?.stopImmediatePropagation();
      this.opened.set('');
    }
  }

  sidebar = this.sidebar_s.sidebar
}
