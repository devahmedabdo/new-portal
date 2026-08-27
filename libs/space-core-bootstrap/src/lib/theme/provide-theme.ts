import { provideEnvironmentInitializer } from '@angular/core';

import { initializeTheme } from './theme.state';

export function provideTheme() {

  return provideEnvironmentInitializer(() => {

    initializeTheme();

  });

}