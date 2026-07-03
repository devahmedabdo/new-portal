import { Component, computed, inject } from '@angular/core';
import { Icon } from '../icon/icon';
import { Router, RouterLink } from '@angular/router';
import { RouteDataService } from '../../services/route-data-service';
import { LangPipe } from '../../pipes/lang-pipe';

@Component({
  selector: 'breadcrumbs',
  imports: [Icon, LangPipe, RouterLink],
  templateUrl: './breadcrumbs.html',
  styleUrl: './breadcrumbs.scss'
})
export class Breadcrumbs {
  route_data_s = inject(RouteDataService)
  router = inject(Router)
  titles = computed(() => this.route_data_s.data()['titles'] || []);
}
