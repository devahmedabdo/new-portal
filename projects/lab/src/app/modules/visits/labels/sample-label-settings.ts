import { Injectable, signal } from '@angular/core';

import { SAMPLE_LABEL_SIZES, SampleLabelSize } from './sample-labels';

export interface SampleLabelPreferences {
  /** Print tube labels when samples are collected. */
  print: boolean;
  size: SampleLabelSize;
}

const STORAGE_KEY = 'lis.sampleLabels';
const DEFAULTS: SampleLabelPreferences = { print: false, size: '50x25' };

function read(): SampleLabelPreferences {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<SampleLabelPreferences> | null;
    return {
      print: stored?.print === true,
      size: SAMPLE_LABEL_SIZES.includes(stored?.size as SampleLabelSize)
        ? (stored!.size as SampleLabelSize)
        : DEFAULTS.size,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

/**
 * Whether THIS computer prints tube labels, and on what size.
 *
 * Per device, not per lab, on purpose: a barcode printer is plugged into one
 * reception desk, not into the laboratory. A lab-wide switch would send label
 * jobs to the office printer at the other desk, or hide labels from the one
 * desk that has the printer. Off until somebody turns it on at a computer that
 * has one — labels are optional.
 */
@Injectable({ providedIn: 'root' })
export class SampleLabelSettings {
  readonly preferences = signal<SampleLabelPreferences>(read());

  update(patch: Partial<SampleLabelPreferences>): void {
    const next = { ...this.preferences(), ...patch };
    this.preferences.set(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage refused (private window): the choice still holds for this session.
    }
  }
}
