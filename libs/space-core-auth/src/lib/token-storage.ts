export abstract class TokenStorage {

  abstract accessToken(): string | null;

  abstract refreshToken(): string | null;

  abstract save(
    accessToken: string,
    refreshToken?: string
  ): void;

  abstract clear(): void;

}