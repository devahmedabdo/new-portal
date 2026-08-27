import { Injectable, signal } from "@angular/core";

export interface SpriteIcon {
  id: string;
  ltrOnly: boolean;
}

export interface IconGroup {
  cat: string;
  icons: SpriteIcon[];
}

@Injectable({ providedIn: 'root' })
export class IconSpriteService {
  private iconDirMap = signal<Map<string, boolean>>(new Map());
  private inFlight = new Map<string, Promise<void>>();
  private loaded = new Set<string>();
  private groupsByPath = new Map<string, IconGroup[]>();

  readonly map = this.iconDirMap.asReadonly();

  loadSprite(spritePath: string): Promise<void> {
    if (this.loaded.has(spritePath)) return Promise.resolve();
    if (this.inFlight.has(spritePath)) return this.inFlight.get(spritePath)!;

    const promise = fetch(spritePath)
      .then((res) => res.text())
      .then((text) => {
        const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
        const map = new Map(this.iconDirMap());
        doc.querySelectorAll('[dir="ltr"]').forEach((s) => {
          if (s.id) map.set(s.id, true);
        });
        this.iconDirMap.set(map);
        this.groupsByPath.set(spritePath, this.readGroups(doc));
        this.loaded.add(spritePath);
      })
      .catch((e) => console.error('Failed to load sprite metadata', spritePath, e))
      .finally(() => this.inFlight.delete(spritePath));

    this.inFlight.set(spritePath, promise);
    return promise;
  }

  getGroups(spritePath: string): Promise<IconGroup[]> {
    return this.loadSprite(spritePath).then(() => this.groupsByPath.get(spritePath) ?? []);
  }

  private readGroups(doc: Document): IconGroup[] {
    const groups = new Map<string, SpriteIcon[]>();

    doc.querySelectorAll('[id][cat]').forEach((element) => {
      const id = element.getAttribute('id');
      const cat = element.getAttribute('cat');

      if (!id || !cat) return;

      const icons = groups.get(cat) ?? [];
      icons.push({
        id,
        ltrOnly: element.getAttribute('dir') === 'ltr',
      });
      groups.set(cat, icons);
    });

    return Array.from(groups, ([cat, icons]) => ({ cat, icons }));
  }
}