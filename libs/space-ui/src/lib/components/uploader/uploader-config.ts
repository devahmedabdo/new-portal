import { InjectionToken } from '@angular/core';

export interface UploaderConfig {
  /** Default `accept` string for every uploader in the app. */
  accept?: string;
  /** Default ceiling in megabytes. */
  max_size?: number;
  /** Default ceiling on file COUNT, used only when `multiple`. */
  max_files?: number;
  classes?: string;
}

export const UPLOADER_CONFIG = new InjectionToken<UploaderConfig>('UPLOADER_CONFIG');
