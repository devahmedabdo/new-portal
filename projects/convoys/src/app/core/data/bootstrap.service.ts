/**
 * First-run setup.
 *
 * The previous app needed no setup at all — it shipped its price list inside
 * the code and filed every patient into one flat list. Keeping that "open it
 * and start typing" quality is worth an initializer: a brand-new install gets
 * the catalogue and an open convoy before the first screen paints, so nothing
 * greets the user with an empty state they have to clear before they can work.
 *
 * It only fires on a genuinely empty database. A lab that has deliberately
 * emptied its price list does not want it back on the next launch.
 */
import { Injectable, inject } from '@angular/core';
import { LangService } from '@space/core-translate';

import { ConvoysStore, todayIso } from './convoys.store';
import { TestsStore } from './tests.store';
import { VisitsStore } from './visits.store';

@Injectable({ providedIn: 'root' })
export class BootstrapService {
  private readonly convoys = inject(ConvoysStore);
  private readonly visits = inject(VisitsStore);
  private readonly tests = inject(TestsStore);
  private readonly lang = inject(LangService);

  async init(): Promise<void> {
    const fresh =
      this.tests.all().length === 0 &&
      this.visits.all().length === 0 &&
      this.convoys.all().length === 0;

    if (fresh) await this.tests.seedDefaults();

    // Even on a non-fresh install: a database whose only convoy was deleted
    // still needs somewhere to register today's patients.
    this.convoys.ensureOne(this.defaultConvoyName());
  }

  private defaultConvoyName(): string {
    const date = todayIso();
    return this.lang.lang() === 'en' ? `Convoy ${date}` : `قافلة ${date}`;
  }
}
