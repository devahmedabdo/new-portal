/**
 * The two clicks the old app played when a test went into or out of a basket.
 *
 * They are worth keeping. Registration is done at a queue, looking at the
 * patient rather than the screen, and the sound is what tells the person typing
 * that Enter actually landed. It is a preference because the same sound in a
 * quiet clinic room is an intrusion, and because a shared tablet may be muted
 * anyway.
 *
 * The elements are created once and rewound rather than re-created per event:
 * the original allocated a new `Audio()` on every add, which on a fast run of
 * twenty codes left twenty decoders alive at once.
 */
import { Injectable, computed } from '@angular/core';

import { Stored } from '../data/local-db';

type Cue = 'add' | 'remove';

@Injectable({ providedIn: 'root' })
export class SoundService {
  private readonly preference = new Stored<boolean>('sound', true);
  private readonly players = new Map<Cue, HTMLAudioElement>();

  readonly enabled = computed(() => this.preference.value() !== false);

  setEnabled(enabled: boolean): void {
    this.preference.set(enabled);
    if (enabled) this.play('add');
  }

  add(): void {
    this.play('add');
  }

  remove(): void {
    this.play('remove');
  }

  private play(cue: Cue): void {
    if (!this.enabled()) return;

    void this.player(cue).then((player) => {
      // Rewind: a second Enter within the clip's length would otherwise be
      // silent, which reads as "it did not register".
      player.currentTime = 0;
      // Autoplay is blocked until the page has been interacted with, and a
      // rejected promise here is not something the user needs to hear about.
      return player.play().catch(() => undefined);
    });
  }

  /**
   * The clip, as a blob the page owns.
   *
   * Pointing `<audio>` straight at `media/add.mp3` looks simpler, but a media
   * element fetches with a `Range` header, and a ranged request answered from
   * the service worker's cache is exactly the kind of thing that works online
   * and goes silent offline. `fetch()` is intercepted cleanly, so the file is
   * read once, turned into an object URL, and played from memory afterwards.
   */
  private async player(cue: Cue): Promise<HTMLAudioElement> {
    const existing = this.players.get(cue);
    if (existing) return existing;

    const url = cue === 'add' ? 'media/add.mp3' : 'media/delete.mp3';
    let source = url;
    try {
      const response = await fetch(url);
      if (response.ok) source = URL.createObjectURL(await response.blob());
    } catch {
      // Fall back to the plain URL — no worse than not trying.
    }

    // Another cue may have raced us here while the fetch was in flight.
    const raced = this.players.get(cue);
    if (raced) return raced;

    const audio = new Audio(source);
    audio.preload = 'auto';
    audio.volume = 0.5;
    this.players.set(cue, audio);
    return audio;
  }
}
