import { Injectable, signal, Signal } from "@angular/core";

@Injectable({
  providedIn: "root",
})
export class LayoutService {
  isDark = signal(localStorage.getItem('theme') === 'dark');
  isMobile = signal(this.checkIsMobile());
  isRTL = signal(localStorage.getItem('lang') == 'ar');

  checkIsMobile(): boolean {
    const ua = navigator.userAgent || '';
    const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobi/i.test(ua);
    const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 1;
    const isMacOS = /Macintosh|Mac OS X/.test(ua);
    const isStandaloneMacPWA = isMacOS && window.matchMedia?.('(display-mode: standalone)').matches;
    const smallScreen = window.innerWidth < 769;
    let _isMob = (isMobileUA && isTouchDevice && !isStandaloneMacPWA) || smallScreen
    return _isMob;
  }
}