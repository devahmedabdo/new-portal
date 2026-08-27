type TimingFunction =
  | 'linear'
  | 'ease'
  | 'ease-in'
  | 'ease-out'
  | 'ease-in-out'
  | 'step-start'
  | 'step-end';

export interface AnimationSettings {
  enabled: boolean;
  duration: number;
  type: TimingFunction;
}

export const DEFAULT_ANIMATION_SETTINGS: AnimationSettings = {
  enabled: true,
  duration: 150,
  type: 'ease-in',
};

export const ANIMATION_STORAGE_KEY = 'space.animation';
