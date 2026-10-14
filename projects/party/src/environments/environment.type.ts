export interface AppEnvironment {
  production: boolean;
  /**
   * The party API (`apps/party`, port 5004). May carry a PATH (`https://host/api`)
   * when the API is reached through the nginx that serves the app — which is
   * why it is never handed to socket.io; see `socketUrl`.
   */
  apiUrl: string;
  /**
   * Where the room socket connects — an ORIGIN, never a path. socket.io reads
   * anything after the origin as a NAMESPACE, so `https://host/api` would make
   * it look for `/api/party` and fail without a word. The app adds `/party`.
   */
  socketUrl: string;
}
