import { inject } from '@angular/core';

import { StorageService } from '@space-core-storage';

import { AnimationService } from './animation.service';

import {
  ANIMATION_STORAGE_KEY,
  DEFAULT_ANIMATION_SETTINGS,
  AnimationSettings,
} from './animation-config';

export function initializeAnimation(): void {

  const storage = inject(StorageService);

  const service = inject(AnimationService);

  const settings =
    storage.get<AnimationSettings>(
      ANIMATION_STORAGE_KEY,
      DEFAULT_ANIMATION_SETTINGS,
    )!;

  service.initialize(settings);

}

export function applyAnimation(
  settings: AnimationSettings,
): void {

  const root = document.documentElement;

  root.style.setProperty(
    '--animation-duration',
    `${settings.duration}ms`,
    
  );
  root.style.setProperty(
    '--animation-type',
    `${settings.type}`,
    
  );

   

}