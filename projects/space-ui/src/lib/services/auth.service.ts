import { inject, Injectable, signal, WritableSignal } from "@angular/core";
import { ApiService } from "./api.service";

@Injectable({
  providedIn: "root",
})
export class  AuthService {
   api = inject(ApiService)
   token=signal<string | null>(localStorage.getItem('token'))
   register=signal<any>(null)
   logout(){}
}
