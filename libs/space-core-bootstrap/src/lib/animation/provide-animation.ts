import { provideEnvironmentInitializer } from '@angular/core';
import { initializeAnimation } from './animation.state';

export function provideAnimation() {
  return provideEnvironmentInitializer(() => {
    initializeAnimation();
  });
}
