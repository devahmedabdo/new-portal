import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Badge, Btn, Icon, Loading, Popup, Tone } from '@space/ui';

import { TimeAgoPipe } from '../../../../shared/time-ago.pipe';
import { NotificationRow } from '../../../models/erp.models';
import { NotificationCenterService } from '../../../services/notification-center.service';

/**
 * The bell, and the panel behind it.
 *
 * ## It owns no state, and that is the point
 *
 * Every signal it renders comes from `NotificationCenterService`, which is
 * `providedIn: 'root'` and holds the application's single socket. That is what
 * makes section 28 true without this component doing anything: a quality
 * notification arriving while somebody is deep in inventory updates the bell,
 * because the bell is a VIEW over shell state rather than a page fetching its
 * own.
 *
 * It also means two bells — the header and, say, a narrow-screen layout —
 * cannot disagree about the count, because there is only one count.
 *
 * ## Live, with a fallback that is not a poll
 *
 * The service pushes over a websocket and re-reads on connect, on reconnect and
 * after every action. A factory whose websocket port is blocked by a switch
 * still has a correct bell whenever the page loads or anything is acted on — no
 * timer, no request every thirty seconds for a number that changes twice a week.
 *
 * ## An URGENT row is visibly different, and nothing pops up
 *
 * Section 18: priority affects presentation. It deliberately does NOT open a
 * browser notification — an interruption per event is how people disable the
 * whole thing, and then the one that mattered is missed too. An urgent unread
 * row is coloured and the bell itself changes, because "a reel failed
 * inspection" must not look like "a production order finished".
 *
 * ## The row draws itself
 *
 * `style.icon` and `style.color` come from the server that raised it, so a new
 * kind of event needs no change here. The text is a translation key with
 * parameters, so it reads in the language the reader chose rather than the one
 * the actor happened to be using.
 */
@Component({
  selector: 'app-notification-bell',
  templateUrl: './notification-bell.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Popup, Btn, Icon, Badge, Tone, Loading, TimeAgoPipe],
})
export class NotificationBell implements OnInit {
  private readonly center = inject(NotificationCenterService);
  private readonly router = inject(Router);

  // Straight through from the shell's state. No local copies — see the note.
  protected readonly rows = this.center.rows;
  protected readonly unread = this.center.unread;
  protected readonly loading = this.center.loading;
  protected readonly loadingMore = this.center.loadingMore;
  protected readonly hasMore = this.center.hasMore;
  protected readonly live = this.center.live;

  protected readonly opened = signal(false);

  /**
   * Which of the panel's two tabs is showing. Lives on the SERVICE, not here.
   *
   * The tab decides what is fetched, so it belongs with the fetching — and
   * keeping it here would mean the panel forgot which tab you were on every
   * time the popup closed.
   */
  protected readonly view = this.center.view;

  /** The panel's tabs, in order. Rendered by `@for` so both read the same list. */
  protected readonly tabs = ['unread', 'all'] as const;

  /**
   * Whether anything unread is urgent, which changes the bell itself.
   *
   * A count alone cannot say "one of these is a failed quality result on a reel
   * about to ship", and that is exactly the case where somebody must look now
   * rather than at lunchtime.
   */
  protected readonly hasUrgent = computed(() => this.center.urgent().length > 0);

  /** How many of the unread are WORK, as opposed to news. */
  protected readonly actionableCount = computed(
    () => this.center.actionable().filter((row) => !row.isRead).length,
  );

  ngOnInit(): void {
    /*
     * `start()` is idempotent, so calling it here is safe even though the shell
     * may also call it on login. The bell is the component that is always
     * present once somebody is signed in, which makes it the reliable place to
     * be sure the connection exists.
     */
    this.center.start();
  }

  protected onToggle(open: boolean): void {
    this.opened.set(open);
    // Opening the panel is the moment to be certain it is current — cheap, and
    // it covers the case where the socket has been down unnoticed.
    if (open) this.center.refresh();
  }

  /**
   * Switch between unread and everything.
   *
   * It re-fetches rather than filtering the twelve rows already in hand: if
   * those twelve are all read while older unread rows exist, a local filter
   * would show an empty "unread" tab beside a badge saying 5, and a bell that
   * contradicts itself is worse than a bell with one view.
   */
  protected setView(view: 'unread' | 'all'): void {
    this.center.setView(view);
  }

  /**
   * Reading it and going where it points are one gesture.
   *
   * Acknowledgement deliberately is NOT. A notification that required somebody
   * to confirm they dealt with it must not be discharged by the act of opening
   * the screen, or the distinction is decorative — the centre offers that
   * button, the bell offers the journey.
   */
  protected open(row: NotificationRow, panel: Popup): void {
    if (!row.isRead) this.center.markRead(String(row._id));

    // The panel does not close on its own — `auto_close` is off so that a tab
    // click does not dismiss it — so a row that navigates must close it, or the
    // reader lands on the target screen with the bell still covering it.
    if (row.link) {
      panel.close();
      void this.router.navigateByUrl(row.link);
    }
  }

  protected markAllRead(): void {
    this.center.markAllRead();
  }

  /** The next page, appended under the rows already on screen. */
  protected loadMore(): void {
    this.center.loadMore();
  }

  /**
   * The way to the notification centre, which is where the inbox is READ.
   *
   * The panel is a window on the newest work — twelve rows at a time, up to a
   * ceiling — so everything it cannot do (filter by category, search, page
   * through a year, change what is delivered at all) lives on that screen. The
   * gear is the door to it, and it closes the panel on the way so nobody lands
   * on the centre with the bell still covering it.
   */
  protected openCentre(panel: Popup): void {
    panel.close();
    void this.router.navigateByUrl('/notifications');
  }

  protected dismiss(row: NotificationRow, event: Event): void {
    event.stopPropagation();
    this.center.dismiss(String(row._id));
  }

  /**
   * Whether a row is shouting.
   *
   * From its PRIORITY, not its style colour: the style says what kind of event
   * it was — a success is green whatever its urgency — while this says how
   * loudly it is asking. Only `urgent` earns a visual difference, because a
   * scheme where three of four levels are decorated is one where none of them
   * reads as special.
   */
  protected isUrgent(row: NotificationRow): boolean {
    return row.priority === 'urgent' && !row.isRead;
  }

  /** Whether this row is still asking for something. */
  protected isActionable(row: NotificationRow): boolean {
    return (
      (row.notificationType === 'action_required' ||
        row.notificationType === 'approval_required') &&
      (row.notificationStatus === 'unread' || row.notificationStatus === 'read')
    );
  }
}
