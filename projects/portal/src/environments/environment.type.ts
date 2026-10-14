export interface AppEnvironment {
  production: boolean;
  /**
   * Space ADMIN API origin — the platform-operator app (`apps/admin`), which
   * listens on 5001 by default so it can run beside the tenant API on 5000.
   *
   * Admin principals are global: there is no tenant to resolve, so there is no
   * `serviceCode` in the credentials and no per-tenant origin to build. One
   * origin serves the whole portal.
   */
  apiUrl: string;
}
