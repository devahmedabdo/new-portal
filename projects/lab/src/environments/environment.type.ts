export interface AppEnvironment {
  production: boolean;
  /**
   * Space LIS API origin. The tenant is resolved from the `serviceCode` sent
   * with the login credentials, not from the host, so one origin serves every
   * tenant.
   */
  apiUrl: string;
  /** Socket.IO origin for `notification.created` (usually the API origin). */
  socketUrl: string;
  /**
   * Tenant-aware API origin. `{tenant}` is replaced at runtime with the
   * service code entered on the login screen (backend resolves the tenant
   * from the subdomain).
   */
  apiDomainTemplate: string;
  /** Path prefix of the dashboard API on the tenant origin. */
  apiBasePath: string;
  /** Serve mock adapters instead of real HTTP for unverified endpoints. */
  useMocks: boolean;
  /** Laravel Reverb (websockets) connection. */
  reverb: {
    key: string;
    /** `{tenant}` is replaced with the active service code. */
    host: string;
    port: number;
    scheme: 'http' | 'https';
    /** Path prefix before `/app/{key}` (server proxies Reverb at /ws). */
    path: string;
  };
}
