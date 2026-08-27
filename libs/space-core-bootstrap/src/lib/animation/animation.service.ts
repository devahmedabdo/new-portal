import { Injectable } from '@angular/core';

import {
  AnimationSettings,
  DEFAULT_ANIMATION_SETTINGS,
} from './animation-config';

import { applyAnimation } from './animation.state';

import { StorageService } from '@space-core-storage';

@Injectable({
  providedIn: 'root',
})
export class AnimationService {

  private settings: AnimationSettings = DEFAULT_ANIMATION_SETTINGS;

  constructor(private storage: StorageService) {}

  initialize(settings: AnimationSettings): void {
    this.settings = settings;
    applyAnimation(settings);
  }

  get value(): AnimationSettings {
    return this.settings;
  }

  get duration(): number {
    return this.settings.duration;
  }

  get enabled(): boolean {
    return this.settings.enabled;
  }

  get type(): AnimationSettings['type'] {
    return this.settings.type;
  }

  update(settings: Partial<AnimationSettings>): void {

    this.settings = {
      ...this.settings,
      ...settings,
    };

    this.storage.set('space.animation', this.settings);

    applyAnimation(this.settings);
  }

}