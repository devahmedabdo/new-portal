import { Injectable, inject, signal } from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs/operators';
import { RouteData } from '../interfaces/route-data';

@Injectable({ providedIn: 'root' })
export class RouteDataService {
  private router = inject(Router);
  private a_route = inject(ActivatedRoute);

  data = signal<RouteData|any>({});
  constructor() {
    this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe(() => {
        const deepestRoute = this.getDeepestChild(this.a_route);
        deepestRoute.data.subscribe(((data:Partial<RouteData>)=>{
            this.data.set(data);
        }))
      });

    // const deepestRoute = this.getDeepestChild(this.a_route);
    // this.data.set(deepestRoute.snapshot?.data);
  }

  private getDeepestChild(route: ActivatedRoute): ActivatedRoute {
    while (route.firstChild) {
      route = route.firstChild;
    }
    return route;
  }
}
