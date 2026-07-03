import { inject, Injectable, signal, WritableSignal } from "@angular/core";
// import { RetmMessageService } from "./message-services";
import { BehaviorSubject, of } from "rxjs";
import { catchError, map } from "rxjs/operators";
import { ChachData } from "../interfaces/chach";
import { ApiService } from "./api.service";
import { HttpErrorResponse } from "@angular/common/http";
// import { RestApiService } from "./api.service";
export interface CacheDataPayload {
  name:string;
  params?: string;
  get_cache?:boolean;
}
@Injectable({
  providedIn: "root",
})
export class CacheService {

  default_value: { [x: string]: WritableSignal<any> } = {
    status: signal([
      {
        name: {
          ar: 'غير فعال',
          en: 'Inactive',
        },
        id: 0
      },
      {
        name: {
          ar: 'فعال',
          en: 'Active',
        },
        id: 1
      },
    ]),
  }

  cached_data = new Map(Object.entries(this.default_value))

  api_s = inject(ApiService)
  api_urls: { [x: string]: string } = {
    branches: 'dashboard/shared/select/facility/profiled?filter[scope][withTrashed]=true',
    accounts: 'dashboard/accounting/accounts/select/primary',
    tags: 'shared/select/tags?'
  };

  get_data({ name, params = '', get_cache = true }: CacheDataPayload) {
    const url = this.api_urls[name] + params;
    const splited: string[] = url.split('?').filter(e => e.trim() !== '');
    const formated_url: string = splited[0] + '?' + splited.slice(1).join('&')
    const stored_cache = this.cached_data.get(name)
    console.log('splited url :', splited)
    console.log('formated url :', formated_url)
    if (stored_cache && get_cache) return of(stored_cache())
    return this.api_s.get(formated_url).pipe(
      map((data: any) => {
        this.cached_data.set(name, signal(data))
        return data;
      }),
    );
  }

  deleteValue(type: string) {
    // if (type) this.data[type].data?.set(undefined); 
  }
  deleteMany(...names: string[]) {
    // names.forEach((name) => {
    //   this.data[name].data?.set(undefined);
    // });
  }
  deleteAllValue() {
    // Object.keys(this.data).forEach((ele) => {
    //   this.data[ele].data?.set(undefined);
    // });
  }
}
