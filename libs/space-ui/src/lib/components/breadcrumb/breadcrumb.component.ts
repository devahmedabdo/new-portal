import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { BreadcrumbProvider } from "./breadcrumb.provider";
import { TranslocoDirective } from "@jsverse/transloco";
import { RouterLink } from "@angular/router";
import { Icon } from '../icon/icon';

@Component({
  selector: 'sa-breadcrumb',
  templateUrl: './breadcrumb.html',
  imports: [RouterLink, TranslocoDirective, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Breadcrumb {
  protected readonly host = inject(BreadcrumbProvider, { optional: true });
}