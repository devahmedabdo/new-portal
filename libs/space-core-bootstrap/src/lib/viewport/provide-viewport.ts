import {
  EnvironmentProviders,
  inject,
  makeEnvironmentProviders,
  provideAppInitializer,
} from '@angular/core';

import { ViewportService } from './viewport.service';

export function provideViewport(): EnvironmentProviders {
  return makeEnvironmentProviders([
    ViewportService,
    provideAppInitializer(() => {
      inject(ViewportService);
    }),
  ]);
}