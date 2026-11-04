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
  IsActiveMatchOptions,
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
import {
  Icon,
  TooltipDirective,
  Btn,
  Popup,
  MenuItem,
} from '@space/ui';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService, LocalizedPipe } from '@space/core-translate';
import { ViewportService } from '@space/core-bootstrap';
import { SidebarLink } from './interfaces/sidebar.interface';
import { Logo } from '../../../components/logo/logo';
import { menuLitAt } from '../../../../navigation/menus';

@Component({
  selector: 'sidebar',
  imports: [
    RouterLink,
    NgClass,
    TranslocoDirective,
    Icon,
    RouterLinkActive,
    Btn,
    Popup,
    MenuItem,
    TooltipDirective, LocalizedPipe,
    Logo,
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

  /**
   * A submenu link is active on ITS path only. Prefix matching lit two rows at
   * once whenever one entry's path starts another's — `/whatsapp` under
   * `/whatsapp/messages`, `/expenses` under `/expenses/summary`. Query params
   * are ignored so a page that keeps a tab in the URL stays highlighted.
   */
  /** Where the user is, for the menu pages' entries. */
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.url),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  /** A menu page's entry (Settings, the Catalogue…) is lit on its page and every screen it lists. */
  protected hubActive(menu: SidebarLink): boolean {
    return menuLitAt(this.url(), menu);
  }

  protected readonly subLinkActive: IsActiveMatchOptions = {
    paths: 'exact',
    queryParams: 'ignored',
    matrixParams: 'ignored',
    fragment: 'ignored',
  };
}
