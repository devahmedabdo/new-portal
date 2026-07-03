import { inject, Injectable, signal, NgZone  } from "@angular/core";
// import { TranslateService } from "@ngx-translate/core";

@Injectable({
  providedIn: "root",
})
export class AppTranslateService {
  // private translate = inject(TranslateService)

  lang = signal<string>(localStorage.getItem('lang') || 'ar');
  toggleLang() {
    localStorage.setItem('lang', this.lang() === 'ar' ? 'en' : 'ar');
    location.reload();
  }
  applyLang(lang: string, ) {
    console.log('applyLang', lang)
    this.lang.set(lang);
    // this.translate.setDefaultLang(lang);
    document.documentElement.setAttribute("lang", lang);
    document.documentElement.setAttribute("xml:lang", lang);
    document.body.setAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    localStorage.setItem('lang', lang);
    
    // this.translate.use(lang);
  }
}