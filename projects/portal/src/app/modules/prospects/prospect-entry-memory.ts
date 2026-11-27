import { Injectable } from '@angular/core';

import { ProspectChannel, ProspectState } from './data-access/prospects.models';

/** What one entry hands the next: the group being worked through, and how. */
export interface ProspectCarry {
  country: string;
  channel: ProspectChannel;
  group: string;
  pitch: string;
  prospectState: ProspectState;
}

/**
 * The working session's memory between two new prospects. A day's work is a
 * dozen people from ONE group sent ONE message, so a new form starts from the
 * last one's group, pitch, country and state — and "add the next one" reopens
 * the form after a save instead of closing it.
 */
@Injectable({ providedIn: 'root' })
export class ProspectEntryMemory {
  carry: ProspectCarry | null = null;
  /** The last save asked for another form. */
  again = false;
}
