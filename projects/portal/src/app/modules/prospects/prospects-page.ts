import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Icon, Option, Select, ToastService } from '@space/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { ProspectCountsService } from '../../core/errors/prospect-counts.service';
import { PERM } from '../../core/permissions/perm-keys';
import { ProspectsApi } from './data-access/prospects.api';
import {
  countryName,
  CURRENT_SYSTEMS,
  isProfileLink,
  shortLink,
  localDay,
  LOST_REASONS,
  OPEN_STATES,
  PROSPECT_CHANNELS,
  PROSPECT_COUNTRIES,
  PROSPECT_FRIENDSHIPS,
  PROSPECT_ROLES,
  PROSPECT_STATES,
  ProspectRow,
  ProspectState,
} from './data-access/prospects.models';
import { ProspectEntryMemory } from './prospect-entry-memory';
import { ProspectFormModal } from './prospect-form-modal';

type Tone = 'warning' | 'primary' | 'success' | 'neutral' | 'error';
const TONE: Record<ProspectState, Tone> = {
  new: 'neutral',
  messaged: 'neutral',
  seen: 'primary',
  replied: 'warning',
  interested: 'warning',
  trial: 'warning',
  won: 'success',
  lost: 'error',
  no_reply: 'neutral',
};

/**
 * Prospects (`/prospects`) — the people we went after: found in laboratories'
 * Facebook groups mostly, messaged, and followed until they subscribe or say no
 * and why. See `apps/admin/src/modules/prospects/FRONTEND.md`.
 *
 * The day's work is the follow-ups that are due (the sidebar's number, and the
 * *Due today* filter) and the new people from today's group — whose form starts
 * from the last one's group and message, and can reopen itself after a save.
 */
@Component({
  selector: 'app-prospects-page',
  templateUrl: './prospects-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Badge,
    Btn,
    Icon,
    HasPermDirective,
    LocalizedPipe,
    DatePipe,
    RouterLink,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ProspectRow>({
      // A pasted Facebook link is sent cut to what names the person; the server finds them by it.
      fetch: (query) => {
        const api = inject(ProspectsApi);
        return api.list(isProfileLink(query.search) ? { ...query, search: shortLink(query.search) } : query);
      },
      headerKeys: [
        { key: 'name', labelKey: 'portal.prospects.fields.name', fixed: true },
        { key: 'country', labelKey: 'portal.prospects.fields.country', hideable: true },
        { key: 'group', labelKey: 'portal.prospects.fields.group', hideable: true },
        { key: 'prospectState', labelKey: 'portal.prospects.fields.state' },
        { key: 'nextFollowUpOn', labelKey: 'portal.prospects.fields.nextFollowUpOn' },
        { key: 'createdAt', labelKey: 'portal.prospects.fields.createdAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'portal.prospects.searchPlaceholder' },
      filter: { active: true, columns: ['due', 'prospectState', 'friendship', 'country', 'channel', 'lostReason', 'role', 'currentSystem'] },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.prospects.emptyTitle',
          descriptionKey: 'portal.prospects.emptyHint',
          actions: [
            {
              labelKey: 'portal.prospects.add',
              icon: 'user-add',
              variant: 'primary',
              perm: PERM.prospectsCreate,
              run: () => inject(ModalService).open(ProspectFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'portal.prospects.noMatch',
          descriptionKey: 'portal.prospects.noMatchHint',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
          actions: [
            {
              // A link searched for and not found is somebody not saved yet: add them with it.
              labelKey: 'portal.prospects.add',
              icon: 'user-add',
              variant: 'primary',
              perm: PERM.prospectsCreate,
              run: () => {
                const search = injectDataTable<ProspectRow>().currentQuery().search;
                const profileUrl = isProfileLink(search) ? search.trim() : null;
                inject(ProspectEntryMemory).again = false;
                return inject(ModalService).open(ProspectFormModal, { data: { value: 'new', profileUrl } }, 'top');
              },
            },
            { labelKey: 'table.reset', icon: 'reload', run: () => injectDataTable<ProspectRow>().reset() },
          ],
        },
      },
    }),
  ],
})
export class ProspectsPage {
  protected readonly PERM = PERM;
  protected readonly states = PROSPECT_STATES;
  protected readonly reasons = LOST_REASONS;
  protected readonly roles = PROSPECT_ROLES;
  protected readonly channels = PROSPECT_CHANNELS;
  protected readonly systems = CURRENT_SYSTEMS;
  protected readonly countries = PROSPECT_COUNTRIES;
  protected readonly friendships = PROSPECT_FRIENDSHIPS;
  protected readonly countryName = countryName;

  private readonly api = inject(ProspectsApi);
  private readonly store = injectDataTable<ProspectRow>();
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly counts = inject(ProspectCountsService);
  private readonly memory = inject(ProspectEntryMemory);
  private readonly destroyRef = inject(DestroyRef);

  /** The WhatsApp button opens the chat in the portal for an operator who may read them; wa.me otherwise. */
  protected readonly canChat = inject(PermissionsService).has(PERM.whatsappView);

  /** Deep-linkable add/edit: `?prospect=new` or `?prospect=<id>`. */
  protected readonly prospectRoute = injectModalHost().bind({
    param: 'prospect',
    open: (value: unknown) => this.watch(this.modals.open(ProspectFormModal, { data: { value } }, 'top')),
  });

  /** A new one, from the toolbar: forgets an "add another" left over from an earlier round. */
  protected add(): void {
    this.memory.again = false;
    this.prospectRoute.open('new');
  }

  protected tone(state: ProspectState): Tone {
    return TONE[state] ?? 'neutral';
  }

  /** The follow-up day has come, and they are still being worked. */
  protected due(row: ProspectRow): boolean {
    return !!row.nextFollowUpOn && OPEN_STATES.includes(row.prospectState) && row.nextFollowUpOn <= localDay();
  }

  protected digits(phone: string | null | undefined): string {
    const d = String(phone ?? '').replace(/\D/g, '');
    // An Egyptian number written locally (01…) is reached on WhatsApp as 201…
    return d.startsWith('01') && d.length === 11 ? `2${d}` : d;
  }

  protected profileHref(url: string | null | undefined): string | null {
    const u = String(url ?? '').trim();
    if (!u) return null;
    return /^https?:\/\//i.test(u) ? u : `https://${u}`;
  }

  /** Soft delete — the row leaves the list and the analysis. */
  protected remove(row: ProspectRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.prospects.deleteTitle',
        messageKey: 'portal.prospects.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({ icon: 'delete', message: this.transloco.translate('portal.prospects.deleted'), type: 'error' });
        this.store.revalidate();
        this.counts.refresh();
      });
  }

  /**
   * After a save: the list and the sidebar's number again, and — when the form
   * asked for it — the next new one, opened directly rather than through the
   * URL, which is still being cleared of the one that just closed.
   */
  private watch(ref: DialogRef<unknown, ProspectFormModal>): DialogRef<unknown, ProspectFormModal> {
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      if (!saved) return;
      this.store.revalidate();
      this.counts.refresh();
      if (this.memory.again) this.watch(this.modals.open(ProspectFormModal, { data: { value: 'new' } }, 'top'));
    });
    return ref;
  }
}
