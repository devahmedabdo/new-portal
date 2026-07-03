import { inject, Injectable } from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import { DateService } from "./date-services";
import { Filter, Params } from "../interfaces/filter";

@Injectable({
  providedIn: "root",
})
export class FilterService {
  filter: any = {
     
  }
  router = inject(Router)
  a_route = inject(ActivatedRoute)
  date_s = inject(DateService)
  date_keys:string[]=['createdAt[gte]','createdAt[lte]'] 
  url(params: any, set_url: boolean = true): string {
    // console.clear()
    console.log(params)
    const filters :any[] = []
    const queryParams:any = {}
    Object.keys(params).forEach((param:any) => {
      // date reforamte 
      if(this.date_keys.includes(param)) params[param] = this.date_s.dateReformat(params[param]) 

      if (Array.isArray(params[param])) { // its an array
        if (params[param]?.length) {
          filters.push((this.filter?.[param] || param) + `=${params[param].join(',')}`)
          queryParams[param] = params[param].length > 1 ? params[param].join(',') : params[param][0] + ','
        }
      } else { // its an num or string
        if (params[param]!=null) { //if has a value
          filters.push((this.filter?.[param] || param) + `=${params[param]}`)
          queryParams[param] = params[param]
        }
      }
    });
    if (set_url) this.setQueryParams(queryParams)
    return filters.length ? '?' + filters.join('&') : ''
  }

  setQueryParams(queryParams:any) {
    this.router.navigate([], {
      relativeTo: this.a_route,
      queryParams,
    });
  }

  getQueryParams(params: any): Params {
    const urlParams = this.a_route.snapshot.queryParams
    Object.keys(urlParams).forEach((param) => {
       if(this.date_keys.includes(param)){
         params[param] = new Date(urlParams[param])
        }else{
          //  set value in param becayse it exist in url 
          params[param] = urlParams[param].includes(',') ? urlParams[param].split(',') : (isNaN(urlParams[param]) ? urlParams[param] : +urlParams[param])
        }
    });
    return params
  }
  removeQueryParams(params: Params) {
    const urlParams = this.a_route.snapshot.queryParams
    Object.keys(params).forEach((param) => {
      delete urlParams[param]
    });
    this.setQueryParams(urlParams)
  }
}
