export interface AppEnvironment {
  production: boolean;
  /**
   * Space ERP API origin — the offline factory app (`apps/erp`), which listens
   * on 5002 so all three APIs can run side by side (5000 tenant, 5001 admin).
   *
   * The ERP is installed once, on site, for one factory: there is no tenant to
   * resolve, so there is no `serviceCode` in the credentials and no per-tenant
   * origin to build. One origin serves the whole app.
   */
  apiUrl: string;
}
