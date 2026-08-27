import { Observable } from 'rxjs';
import { LoginRequest, AuthSession } from './auth.models';

export abstract class AuthApi<TUser = unknown> {
  abstract login(body: LoginRequest): Observable<AuthSession<TUser>>;

  abstract refresh(token: string): Observable<AuthSession<TUser>>;

  abstract logout(): Observable<void>;
}
