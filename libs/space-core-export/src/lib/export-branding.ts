import { InjectionToken, Signal, signal } from '@angular/core';

/**
 * Optional org/tenant branding surfaced in the report header (PDF, print,
 * on-screen preview): the org name line and the logo image.
 *
 * The lib ships a NO-OP default (empty name, no logo) so apps with no tenant
 * concept work out of the box — the header just renders without them, no
 * error, no `AuthService`/`SystemInitService` dependency inside this lib.
 *
 * Apps that DO have tenant settings provide the real signals once, wherever
 * those services already live (root, or a feature/route providers array):
 *
 *   // apps/reports-app/src/app/app.config.ts
 *   {
 *     provide: EXPORT_BRANDING,
 *     useFactory: (): ExportBranding => {
 *       const init = inject(SystemInitService);
 *       const auth = inject(AuthService);
 *       const lang = inject(LangService);
 *       // init payload wins, login response is the fallback
 *       const settings = computed(() => init.settings() ?? auth.settings());
 *       return {
 *         orgName: computed(() => {
 *           const s = settings();
 *           if (!s) return '';
 *           return lang.lang() === 'ar' ? s.name_ar : s.name_en;
 *         }),
 *         logo: computed(() => settings()?.logo_img || null),
 *       };
 *     },
 *   }
 */
export interface ExportBranding {
  /** Localized organization/tenant name. `''` hides the header line. */
  orgName: Signal<string>;
  /** Tenant logo URL. `null` hides the `<img>` entirely. */
  logo: Signal<string | null>;
}

export const EXPORT_BRANDING = new InjectionToken<ExportBranding>('EXPORT_BRANDING', {
  providedIn: 'root',
  factory: (): ExportBranding => ({ orgName: signal(''), logo: signal(null) }),
});