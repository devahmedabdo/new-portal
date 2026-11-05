import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { Icon } from '@space/ui';

import { PartState, SystemStatus } from '../data-access/system-status.api';
import { STATE_ICON } from '../system-status';

/** The map's own coordinate space: nodes are placed in it, and the lines drawn in it. */
const BOX = { w: 720, h: 300 };
const NODE = { w: 168, h: 52 };

type PartKey = 'admin' | 'lab' | 'whatsapp' | 'party' | 'worker' | 'mongo' | 'redis';

/** Where each part sits: the APIs on the left, what they keep their data in, then the worker. */
const NODES: { key: PartKey; x: number; y: number; icon: string }[] = [
  { key: 'admin', x: 8, y: 12, icon: 'settings' },
  { key: 'lab', x: 8, y: 86, icon: 'flask' },
  { key: 'whatsapp', x: 8, y: 160, icon: 'whatsapp' },
  { key: 'party', x: 8, y: 234, icon: 'tv' },
  { key: 'mongo', x: 276, y: 56, icon: 'database' },
  { key: 'redis', x: 276, y: 190, icon: 'bolt' },
  { key: 'worker', x: 544, y: 124, icon: 'workflow' },
];

/**
 * Who depends on whom. The admin and lab APIs read MongoDB and use Redis
 * (sessions, the job queues); the lab sends WhatsApp messages through the
 * gateway; the worker takes jobs from Redis and writes MongoDB. Party keeps a
 * database of its own and stands apart.
 */
const LINKS: [PartKey, PartKey][] = [
  ['admin', 'mongo'],
  ['admin', 'redis'],
  ['lab', 'mongo'],
  ['lab', 'redis'],
  ['lab', 'whatsapp'],
  ['worker', 'redis'],
  ['worker', 'mongo'],
];

/** Whole class strings per state, so Tailwind finds them. */
const NODE_TONE: Record<PartState, { ring: string; chip: string; dot: string }> = {
  // `primary` is this theme's green; `success` holds blue values (tokens.css).
  up: { ring: 'border-primary-500/60', chip: 'bg-primary-50 text-primary-700 dark:bg-primary-950 dark:text-primary-300', dot: 'bg-primary-500' },
  degraded: { ring: 'border-warning-500', chip: 'bg-warning-50 text-warning-700 dark:bg-warning-950 dark:text-warning-300', dot: 'bg-warning-500' },
  down: { ring: 'border-error-500', chip: 'bg-error-50 text-error-700 dark:bg-error-950 dark:text-error-300', dot: 'bg-error-500' },
  unconfigured: { ring: 'border-edge border-dashed', chip: 'bg-panel-secondary text-ink-muted', dot: 'bg-neutral-400' },
};

type LinkState = 'flowing' | 'strained' | 'broken' | 'idle';
const LINK_CLASS: Record<LinkState, string> = {
  flowing: 'stroke-primary-400 dark:stroke-primary-600 link-flow',
  strained: 'stroke-warning-500 link-dashed',
  broken: 'stroke-error-500 link-dashed',
  idle: 'stroke-edge link-dashed',
};

/**
 * The platform as a map: each server a node coloured by its state (with the
 * state's icon and word, never colour alone), each dependency a line — flowing
 * while both ends are up, amber when one end struggles, broken red when one is
 * down. A node is a button: it takes the person to that part's card.
 *
 * HTML nodes over an SVG of lines, both laid out in the same 720×300 box: the
 * nodes stay real, focusable elements with the app's icons and type, and the
 * SVG only draws what SVG draws well. Wide screens only — below that the cards
 * say everything this does.
 */
@Component({
  selector: 'app-platform-map',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Icon],
  styles: `
    .link-flow {
      stroke-dasharray: 6 8;
      animation: link-flow 1.4s linear infinite;
    }
    .link-dashed {
      stroke-dasharray: 3 6;
    }
    @keyframes link-flow {
      to {
        stroke-dashoffset: -28;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .link-flow {
        animation: none;
      }
    }
  `,
  template: `
    <ng-container *transloco="let t">
      <div class="relative w-full" [style.aspect-ratio]="BOX.w + ' / ' + BOX.h" data-system-map>
        <svg class="absolute inset-0 h-full w-full" [attr.viewBox]="'0 0 ' + BOX.w + ' ' + BOX.h" aria-hidden="true">
          @for (link of links(); track link.id) {
            <path [attr.d]="link.d" fill="none" stroke-width="2" stroke-linecap="round" [attr.class]="link.css" [attr.data-link]="link.id" [attr.data-link-state]="link.state" />
          }
        </svg>
        @for (node of nodes(); track node.key) {
          <button
            type="button"
            class="absolute flex items-center gap-2 rounded-xl border-2 bg-panel px-2.5 text-start shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
            [class]="node.tone.ring"
            [style.left.%]="(node.x / BOX.w) * 100"
            [style.top.%]="(node.y / BOX.h) * 100"
            [style.width.%]="(NODE.w / BOX.w) * 100"
            [style.height.%]="(NODE.h / BOX.h) * 100"
            [attr.aria-label]="t('portal.system.parts.' + node.key + '.name') + ': ' + t('portal.system.states.' + node.state)"
            [attr.data-map-node]="node.key"
            [attr.data-state]="node.state"
            (click)="picked.emit(node.key)"
          >
            <span class="relative flex size-8 shrink-0 items-center justify-center rounded-lg" [class]="node.tone.chip">
              <sa-icon [icon]="node.icon" [size]="18"></sa-icon>
              <span class="absolute -end-1 -top-1 flex size-3">
                @if (node.state === 'down') {
                  <span class="absolute inline-flex size-full rounded-full opacity-75 motion-safe:animate-ping" [class]="node.tone.dot"></span>
                }
                <span class="relative inline-flex size-3 rounded-full ring-2 ring-panel" [class]="node.tone.dot"></span>
              </span>
            </span>
            <span class="min-w-0 leading-tight">
              <span class="block truncate text-sm font-medium text-ink">{{ t('portal.system.parts.' + node.key + '.name') }}</span>
              <span class="flex items-center gap-1 truncate text-xs text-ink-secondary">
                <sa-icon [icon]="node.stateIcon" [size]="12"></sa-icon>
                @if (node.state === 'up' && node.ms !== null) {
                  {{ t('portal.system.ms', { n: node.ms }) }}
                } @else {
                  {{ t('portal.system.states.' + node.state) }}
                }
              </span>
            </span>
          </button>
        }
      </div>
    </ng-container>
  `,
})
export class PlatformMap {
  readonly status = input.required<SystemStatus>();
  /** A node was chosen: the page brings that part's card into view. */
  readonly picked = output<string>();

  private readonly lang = inject(LangService);

  protected readonly BOX = BOX;
  protected readonly NODE = NODE;

  /** Each part's state and answer time, read off the status. */
  private readonly parts = computed(() => {
    const status = this.status();
    const parts: Record<PartKey, { state: PartState; ms: number | null }> = {
      mongo: { state: status.mongo.state, ms: status.mongo.latencyMs },
      redis: { state: status.redis.state, ms: status.redis.latencyMs },
    } as Record<PartKey, { state: PartState; ms: number | null }>;
    for (const service of status.services) parts[service.key] = { state: service.state, ms: service.key === 'admin' ? null : service.latencyMs };
    return parts;
  });

  /** Placed for the reading direction: in Arabic the APIs sit on the right and the flow runs leftward. */
  private readonly placed = computed(() => {
    const rtl = this.lang.rtl();
    return NODES.map((node) => (rtl ? { ...node, x: BOX.w - node.x - NODE.w } : node));
  });

  protected readonly nodes = computed(() => {
    const parts = this.parts();
    return this.placed().map((node) => {
      const part = parts[node.key] ?? { state: 'unconfigured' as PartState, ms: null };
      return { ...node, state: part.state, ms: part.ms, tone: NODE_TONE[part.state], stateIcon: STATE_ICON[part.state] };
    });
  });

  protected readonly links = computed(() => {
    const parts = this.parts();
    const placed = this.placed();
    const at = (key: PartKey) => placed.find((node) => node.key === key)!;
    return LINKS.map(([from, to]) => {
      const a = at(from);
      const b = at(to);
      const states = [parts[from]?.state ?? 'unconfigured', parts[to]?.state ?? 'unconfigured'];
      const state: LinkState = states.includes('unconfigured')
        ? 'idle'
        : states.includes('down')
          ? 'broken'
          : states.includes('degraded')
            ? 'strained'
            : 'flowing';
      return { id: `${from}-${to}`, d: this.path(a, b), state, css: LINK_CLASS[state] };
    });
  });

  /** A curve between two nodes' facing sides — or straight down between two in one column. */
  private path(a: { x: number; y: number }, b: { x: number; y: number }): string {
    if (a.x === b.x) {
      const x = a.x + NODE.w / 2;
      const [top, bottom] = a.y < b.y ? [a.y + NODE.h, b.y] : [b.y + NODE.h, a.y];
      return `M${x} ${top} L${x} ${bottom}`;
    }
    const [left, right] = a.x < b.x ? [a, b] : [b, a];
    const x1 = left.x + NODE.w;
    const y1 = left.y + NODE.h / 2;
    const x2 = right.x;
    const y2 = right.y + NODE.h / 2;
    const bend = (x2 - x1) / 2;
    return `M${x1} ${y1} C${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
  }
}
