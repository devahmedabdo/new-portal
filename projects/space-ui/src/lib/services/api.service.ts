import { inject, Injectable, } from "@angular/core";
import { HttpClient, } from "@angular/common/http";
import { Observable, } from "rxjs";
import { rxResource } from '@angular/core/rxjs-interop';
import { HttpMethod } from "../interfaces/api";
@Injectable({
  providedIn: "root",
})
export class ApiService {
  private http = inject(HttpClient);
  base_url: string = "https://sandbox.retm.sa/api/";
  fetch(url: string, method: HttpMethod, body?: any, main_url: string = 'https://sandbox.retm.sa') {
    return rxResource<any, any>({
      stream: () => {
        const _url = main_url + url
        switch (method) {
          case 'put': return this.http.put<any>(_url, body);
          case 'post': return this.http.post<any>(_url, body);
          case 'patch': return this.http.patch<any>(_url, body);
          case 'delete': return this.http.delete<any>(_url);
          case 'delete_data': return this.http.delete<any>(_url, body);
          default: return this.http.get<any>(_url);
        }
      },
    })
  }
  fetch_observable(url: string, method: HttpMethod, body?: any, main_url: string = 'http://localhost:5000/') {
    const _url = main_url + url
    switch (method) {
      case 'put': return this.http.put<any>(_url, body);
      case 'post': return this.http.post<any>(_url, body);
      case 'patch': return this.http.patch<any>(_url, body);
      case 'delete': return this.http.delete<any>(_url);
      case 'delete_data': return this.http.delete<any>(_url, { body });
      default: return this.http.get<any>(_url);
    }
  }
  get<T>(url: string, main_url = this.base_url, full_response: boolean = false) {
    const options: any = full_response ? { observe: 'response' as const } : {};
    return this.http.get<T>(main_url + url, options);
  }

  post<T>(url: string, body: any, main_url = this.base_url) {
    return this.http.post<T>(main_url + url, body);
  }

  put<T>(url: string, body: any, main_url = this.base_url) {
    return this.http.put<T>(main_url + url, body);
  }

  patch<T>(url: string, body: any, main_url = this.base_url) {
    return this.http.patch<T>(main_url + url, body);
  }

  delete<T>(url: string, main_url = this.base_url) {
    return this.http.delete<T>(main_url + url);
  }

  deleteWithBody<T>(url: string, body: any, main_url = this.base_url) {
    return this.http.delete<T>(main_url + url, { body });
  }
  get_full(url: string, full_response: boolean = false, main_url = this.base_url): Observable<any> {
    const options: any = full_response ? { observe: 'response' as const } : {};
    return this.http.get(main_url + url, options);
  }
} 