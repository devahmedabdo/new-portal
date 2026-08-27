export interface AppEnvironment {
  production: boolean;
  /**
   * RETM HelpDesk API origin.
   *
   * The legacy app pointed BOTH its dev and prod environment files at the live
   * host — there was no local or staging API. Kept as-is so the port talks to
   * the same backend; point the development file elsewhere the moment a
   * staging origin exists.
   */
  apiUrl: string;
  /**
   * Pusher credentials for the notification channel.
   *
   * The app key is public by design — it only identifies the app to Pusher.
   * Subscribing to a private channel still goes through
   * `POST {apiUrl}broadcasting/auth`, which needs the session token.
   */
  pusher: {
    key: string;
    cluster: string;
  };
}
