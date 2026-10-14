export interface AppEnvironment {
  production: boolean;
  /**
   * Space ERP API base — the offline factory app (`apps/erp`), which listens
   * on 5002 so all three APIs can run side by side (5000 tenant, 5001 admin).
   *
   * The ERP is installed once, on site, for one factory: there is no tenant to
   * resolve, so there is no `serviceCode` in the credentials and no per-tenant
   * origin to build. One origin serves the whole app.
   *
   * May carry a PATH (`https://host/api`) when the API is reached through the
   * same nginx that serves the app. That is why it must not be handed to
   * socket.io — see `socketUrl`.
   */
  apiUrl: string;
  /**
   * Where the notification socket connects — an ORIGIN, never a path.
   *
   * Separate from `apiUrl` because socket.io's `io()` reads anything after the
   * origin as a NAMESPACE rather than as a base URL. Given `https://host/api`
   * it would try to join the namespace `/api/erp-notifications`, which does not
   * exist, and the connection would fail with nothing in the network tab to
   * explain it — the bell would simply never update again.
   *
   * Under TLS the two differ: the API is proxied at `/api` on 443 while the
   * socket uses the same origin's default `/socket.io/` path. Over plain HTTP
   * both point at the API port directly.
   */
  socketUrl: string;
}
