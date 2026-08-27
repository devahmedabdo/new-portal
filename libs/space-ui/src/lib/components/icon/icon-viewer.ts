import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Btn } from '../btn/btn';
import { Badge } from '../badge/badge';
import { Card } from '../card/card';
import { Loading } from '../loading/loading';
import { SaControl } from '../sa-control/sa-control';
import { Icon } from './icon';
import { IconGroup, IconSpriteService, SpriteIcon } from './icon-sprite.service';

@Component({
  selector: 'sa-icon-viewer',
  imports: [FormsModule, Badge, Btn, Card, Icon, Loading, SaControl],
  templateUrl: './icon-viewer.html',
})
export class IconViewer implements OnInit {
  private readonly sprite = inject(IconSpriteService);

  readonly spritePath = input('icons/icons.svg');
  readonly allGroups = signal<IconGroup[]>([]);
  readonly activeCategory = signal('');
  readonly search = signal('');
  readonly loading = signal(true);
  readonly copiedIcon = signal<string | null>(null);

  readonly total = computed(() =>
    this.allGroups().reduce((sum, group) => sum + group.icons.length, 0),
  );

  readonly groups = computed(() => {
    const term = this.search().trim().toLowerCase();

    return this.allGroups()
      .filter((group) => !this.activeCategory() || group.cat === this.activeCategory())
      .map((group) => ({
        cat: group.cat,
        icons: term
          ? group.icons.filter((icon) => icon.id.toLowerCase().includes(term))
          : group.icons,
      }))
      .filter((group) => group.icons.length > 0);
  });

  readonly matches = computed(() =>
    this.groups().reduce((sum, group) => sum + group.icons.length, 0),
  );

  ngOnInit(): void {
    this.sprite.getGroups(this.spritePath()).then((groups) => {
      this.allGroups.set(groups);
      this.loading.set(false);
    });
  }

  setCategory(category: string): void {
    this.activeCategory.set(category);
  }

  setSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  async copyIcon(icon: SpriteIcon): Promise<void> {
    await navigator.clipboard.writeText(icon.id);
    this.copiedIcon.set(icon.id);
  }

  label(category: string): string {
    return category
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\b\w/g, (character) => character.toUpperCase());
  }

  trackByGroup(_: number, group: IconGroup): string {
    return group.cat;
  }

  trackByIcon(_: number, icon: SpriteIcon): string {
    return icon.id;
  }
}