import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { ConfirmService, provideModal } from '@space/ui-modal';
import { Alert, Badge, Btn, Datepicker, Icon, SaControl, Selection, ToastService } from '@space/ui';
import { debounceTime, distinctUntilChanged } from 'rxjs';

import { WhatsappCountsService } from '../../../core/errors/whatsapp-counts.service';
import { PERM } from '../../../core/permissions/perm-keys';
import { ChoiceChips } from '../../../shared/choice-chips/choice-chips';
import { ProspectsApi } from '../../prospects/data-access/prospects.api';
import { LOST_REASONS, OPEN_STATES, PROSPECT_STATES, ProspectRow, ProspectState } from '../../prospects/data-access/prospects.models';
import { WhatsappApi } from '../data-access/whatsapp.api';
import { chatTitle, mergeMessages, PENDING_STATUSES, WhatsappChat, WhatsappMessage, whatsappDigits, whatsappFailureKey } from '../data-access/whatsapp.models';

/** The list follows new messages this often; an open conversation a little faster. */
const LIST_EVERY_MS = 5000;
const CHAT_EVERY_MS = 4000;
const CHATS_PER_PAGE = 30;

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
 * *WhatsApp conversations* (`/whatsapp`) — the platform number's chats with the
 * people we sell to, answered here, each beside its prospect's card. See
 * `apps/admin/src/modules/whatsapp/FRONTEND.md` §3–4.
 *
 * Written to be used by the platform's sales agent as much as by a person: one
 * page, every action a labelled button, the composer a plain text box with a
 * Send button, and the state of the person (where they are, why they said no,
 * when to write again) on the same screen as what they said.
 *
 * Opened from a prospect or a demo request with `?phone=<digits>&name=…`: their
 * chat when there is one, otherwise a first message to that number. `?chat=<id>`
 * keeps the open chat in the address.
 */
@Component({
  selector: 'app-whatsapp-inbox-page',
  templateUrl: './whatsapp-inbox-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    ReactiveFormsModule,
    RouterLink,
    DatePipe,
    HasPermDirective,
    Alert,
    Badge,
    Btn,
    Datepicker,
    Icon,
    SaControl,
    Selection,
    ChoiceChips,
  ],
  providers: [...provideModal()],
})
export class WhatsappInboxPage {
  protected readonly PERM = PERM;
  protected readonly states = PROSPECT_STATES;
  protected readonly reasons = LOST_REASONS;
  protected readonly chatTitle = chatTitle;

  private readonly api = inject(WhatsappApi);
  private readonly prospectsApi = inject(ProspectsApi);
  private readonly counts = inject(WhatsappCountsService);
  private readonly permissions = inject(PermissionsService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(NonNullableFormBuilder);

  // ── The list ──────────────────────────────────────────────────────────────
  protected readonly chats = signal<WhatsappChat[]>([]);
  protected readonly listLoaded = signal(false);
  /** False when the platform has no WhatsApp yet — the page says so instead of an empty list. */
  protected readonly available = signal(true);
  protected readonly unreadOnly = signal(false);
  protected readonly unreadCtrl = new FormControl(false, { nonNullable: true });
  protected readonly search = new FormControl('', { nonNullable: true });
  private listPages = 1;
  protected readonly moreChats = signal(false);

  // ── The open conversation ─────────────────────────────────────────────────
  protected readonly selectedId = signal<string | null>(null);
  protected readonly selected = signal<WhatsappChat | null>(null);
  protected readonly messages = signal<WhatsappMessage[]>([]);
  protected readonly messagesLoaded = signal(false);
  private olderPage = 1;
  protected readonly olderExists = signal(false);
  /** A number with no chat yet, opened from a prospect: the first message goes to it. */
  protected readonly newTo = signal<{ phone: string; name: string | null } | null>(null);
  protected readonly composer = new FormControl('', { nonNullable: true });
  /** Bound with `[formGroup]` so Send fires `(ngSubmit)`: a bare `<form>` made the browser reload the page instead. */
  protected readonly composerForm = new FormGroup({ text: this.composer });
  protected readonly sending = signal(false);
  protected readonly media = signal<Record<string, string>>({});
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  // ── The prospect's card ───────────────────────────────────────────────────
  protected readonly prospect = signal<ProspectRow | null>(null);
  protected readonly savingCard = signal(false);
  protected readonly cardError = signal<string | null>(null);
  protected readonly card = this.fb.group({
    name: this.fb.control(''),
    labName: this.fb.control(''),
    prospectState: this.fb.control<string>('replied'),
    lostReason: this.fb.control<string | null>(null),
    lostDetail: this.fb.control(''),
    nextFollowUpOn: this.fb.control<string>(''),
    note: this.fb.control(''),
  });
  protected readonly cardState = signal<string>('replied');

  protected readonly title = computed(() => {
    const chat = this.selected();
    if (chat) return chatTitle(chat);
    const to = this.newTo();
    return to ? to.name || `+${to.phone}` : '';
  });

  private listTimer: ReturnType<typeof setInterval> | null = null;
  private chatTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.stop();
      for (const url of Object.values(this.media())) URL.revokeObjectURL(url);
    });

    this.search.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed()).subscribe(() => this.loadChats(true));
    this.unreadCtrl.valueChanges.pipe(takeUntilDestroyed()).subscribe((on) => this.toggleUnread(!!on));
    this.card.controls.prospectState.valueChanges.pipe(takeUntilDestroyed()).subscribe((state) => this.cardState.set(state));

    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const chat = params.get('chat');
      const phone = whatsappDigits(params.get('phone'));
      if (chat) {
        if (chat !== this.selectedId()) this.open(chat);
      } else if (phone) {
        this.openPhone(phone, params.get('name'));
      }
    });

    this.loadChats(true);
    this.listTimer = setInterval(() => this.loadChats(false), LIST_EVERY_MS);
  }

  // ── List ──────────────────────────────────────────────────────────────────

  protected toggleUnread(on: boolean): void {
    this.unreadOnly.set(on);
    this.loadChats(true);
  }

  protected moreOfList(): void {
    this.listPages += 1;
    this.loadChats(false);
  }

  /** `reset`: back to the first page (a new search). Otherwise every page shown so far, refreshed. */
  private loadChats(reset: boolean): void {
    if (reset) this.listPages = 1;
    const limit = CHATS_PER_PAGE * this.listPages;
    this.api.chats({ search: this.search.value.trim() || undefined, unread: this.unreadOnly(), page: 1, limit: Math.min(limit, 100) }).subscribe({
      next: (page) => {
        this.available.set(true);
        this.listLoaded.set(true);
        this.chats.set(page.data ?? []);
        this.moreChats.set((page.pagination?.total ?? 0) > (page.data?.length ?? 0) && limit < 100);
        // The open chat's row is the freshest copy of it (its prospect, its badge).
        const open = this.selectedId();
        const row = open ? page.data.find((c) => c._id === open) : undefined;
        if (row) this.selected.set(row);
      },
      error: (error: unknown) => {
        this.listLoaded.set(true);
        if (error instanceof ApiError && error.status === 503) {
          this.available.set(false);
          this.stop();
        }
      },
    });
  }

  // ── Opening a chat ────────────────────────────────────────────────────────

  protected select(chat: WhatsappChat): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { chat: chat._id, phone: null, name: null }, replaceUrl: true });
  }

  protected back(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { chat: null, phone: null, name: null }, replaceUrl: true });
    this.close();
  }

  private open(id: string): void {
    this.close();
    this.selectedId.set(id);
    const known = this.chats().find((c) => c._id === id) ?? null;
    this.selected.set(known);
    this.api.chat(id).subscribe({ next: (chat) => this.onChat(chat), error: () => this.back() });
    this.loadMessages(true);
    this.chatTimer = setInterval(() => this.loadMessages(false), CHAT_EVERY_MS);
  }

  /** From a prospect's button: their chat if we ever talked, else a first message to the number. */
  private openPhone(phone: string, name: string | null): void {
    this.api.chatByPhone(phone).subscribe({
      next: ({ chat }) => {
        if (chat) {
          this.select(chat);
          return;
        }
        this.close();
        this.newTo.set({ phone, name });
      },
    });
  }

  private close(): void {
    if (this.chatTimer) clearInterval(this.chatTimer);
    this.chatTimer = null;
    this.selectedId.set(null);
    this.selected.set(null);
    this.messages.set([]);
    this.messagesLoaded.set(false);
    this.olderPage = 1;
    this.olderExists.set(false);
    this.newTo.set(null);
    this.prospect.set(null);
    this.cardError.set(null);
  }

  private onChat(chat: WhatsappChat): void {
    if (chat._id !== this.selectedId()) return;
    this.selected.set(chat);
    if (chat.unreadCount > 0 && this.permissions.has(PERM.whatsappCreate)) {
      this.api.markRead(chat._id).subscribe({
        next: () => {
          this.selected.update((c) => (c && c._id === chat._id ? { ...c, unreadCount: 0 } : c));
          this.chats.update((rows) => rows.map((r) => (r._id === chat._id ? { ...r, unreadCount: 0 } : r)));
          this.counts.refresh();
        },
      });
    }
    this.loadProspect(chat.prospect?._id ?? null);
  }

  // ── Messages ──────────────────────────────────────────────────────────────

  private loadMessages(first: boolean): void {
    const id = this.selectedId();
    if (!id) return;
    const scroller = this.scroller()?.nativeElement;
    const atBottom = !scroller || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
    this.api.messages(id, 1).subscribe({
      next: (page) => {
        if (id !== this.selectedId()) return;
        const before = this.messages().length;
        this.messages.set(mergeMessages(this.messages(), page.data ?? []));
        if (first) this.olderExists.set((page.pagination?.pages ?? 1) > 1);
        this.messagesLoaded.set(true);
        const grew = this.messages().length > before;
        if (first || (grew && atBottom)) this.scrollToEnd();
        // Something new arrived in the open chat: it is read as it arrives.
        if (!first && grew && page.data?.[0]?.direction === 'inbound' && this.permissions.has(PERM.whatsappCreate)) {
          this.api.markRead(id).subscribe({ next: () => this.counts.refresh(), error: () => undefined });
        }
      },
    });
  }

  protected older(): void {
    const id = this.selectedId();
    if (!id) return;
    const next = this.olderPage + 1;
    this.api.messages(id, next).subscribe({
      next: (page) => {
        if (id !== this.selectedId()) return;
        this.olderPage = next;
        this.messages.set(mergeMessages(this.messages(), page.data ?? []));
        this.olderExists.set((page.pagination?.pages ?? next) > next);
      },
    });
  }

  protected send(): void {
    const text = this.composer.value.trim();
    if (!text || this.sending()) return;
    const chat = this.selected();
    const to = this.newTo();
    if (!chat && !to) return;
    this.sending.set(true);
    const request = chat ? this.api.reply(chat._id, text) : this.api.sendTo(to!.phone, text);
    request.subscribe({
      next: (message) => {
        this.sending.set(false);
        this.composer.setValue('');
        if (chat) {
          this.messages.set(mergeMessages(this.messages(), [message]));
          this.scrollToEnd();
        } else {
          this.toaster.show({ icon: 'whatsapp', message: this.transloco.translate('portal.whatsapp.inbox.firstSent'), type: 'success' });
          this.waitForChat(to!.phone, 0);
        }
      },
      error: () => this.sending.set(false),
    });
  }

  /** Ctrl/⌘ + Enter sends; Enter alone is a new line. */
  protected onComposerKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      this.send();
    }
  }

  /** A first message makes its chat once it has left — a few seconds. */
  private waitForChat(phone: string, tries: number): void {
    if (tries > 10 || !this.newTo()) return;
    setTimeout(() => {
      this.api.chatByPhone(phone).subscribe({
        next: ({ chat }) => (chat ? this.select(chat) : this.waitForChat(phone, tries + 1)),
        error: () => this.waitForChat(phone, tries + 1),
      });
    }, 2000);
  }

  protected showMedia(message: WhatsappMessage): void {
    if (this.media()[message._id]) return;
    this.api.media(message._id).subscribe({
      next: (blob) => this.media.update((all) => ({ ...all, [message._id]: URL.createObjectURL(blob) })),
    });
  }

  protected isImage(message: WhatsappMessage): boolean {
    return message.type === 'image' || message.type === 'sticker' || !!message.media?.mimetype?.startsWith('image/');
  }

  protected isAudio(message: WhatsappMessage): boolean {
    return message.type === 'audio' || !!message.media?.mimetype?.startsWith('audio/');
  }

  protected isVideo(message: WhatsappMessage): boolean {
    return message.type === 'video' || !!message.media?.mimetype?.startsWith('video/');
  }

  protected pending(message: WhatsappMessage): boolean {
    return PENDING_STATUSES.includes(message.status);
  }

  protected mapLink(message: WhatsappMessage): string | null {
    const l = message.location;
    return l ? `https://www.openstreetmap.org/?mlat=${l.latitude}&mlon=${l.longitude}#map=17/${l.latitude}/${l.longitude}` : null;
  }

  /** Why a message of ours failed: WhatsApp's refusal code in words, else the gateway's own text. */
  protected errorText(error: string | null): string {
    if (!error) return '';
    const known = whatsappFailureKey(error);
    return known ? this.transloco.translate(known.key, known.params) : error;
  }

  private scrollToEnd(): void {
    setTimeout(() => {
      const el = this.scroller()?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }

  // ── The prospect ──────────────────────────────────────────────────────────

  protected tone(state: string): Tone {
    return TONE[state as ProspectState] ?? 'neutral';
  }

  /** «Save as a prospect» needs both: sending on the platform's WhatsApp, and adding prospects. */
  protected canSaveProspect(): boolean {
    return this.permissions.has(PERM.whatsappCreate) && this.permissions.has(PERM.prospectsCreate);
  }

  private loadProspect(id: string | null): void {
    if (!id) {
      this.prospect.set(null);
      return;
    }
    if (this.prospect()?._id === id || !this.permissions.has(PERM.prospectsView)) return;
    this.prospectsApi.get(id).subscribe({
      next: (row) => {
        this.prospect.set(row);
        this.cardError.set(null);
        this.card.reset({
          name: row.name ?? '',
          labName: row.labName ?? '',
          prospectState: row.prospectState,
          lostReason: row.lostReason ?? null,
          lostDetail: row.lostDetail ?? '',
          nextFollowUpOn: row.nextFollowUpOn ?? '',
          note: row.note ?? '',
        });
        this.cardState.set(row.prospectState);
      },
    });
  }

  /** Only what the card holds is sent — a PATCH leaves every other field of the prospect alone. */
  protected saveCard(): void {
    const row = this.prospect();
    if (!row) return;
    const v = this.card.getRawValue();
    const state = v.prospectState as ProspectState;
    if (state === 'lost' && !v.lostReason) {
      this.cardError.set(this.transloco.translate('portal.whatsapp.card.reasonRequired'));
      return;
    }
    const text = (value: string) => value.trim() || null;
    this.savingCard.set(true);
    this.cardError.set(null);
    this.prospectsApi
      .update(row._id, {
        name: v.name.trim() || row.name,
        labName: text(v.labName),
        prospectState: state,
        lostReason: state === 'lost' ? (v.lostReason as ProspectRow['lostReason']) : null,
        lostDetail: state === 'lost' ? text(v.lostDetail) : null,
        nextFollowUpOn: OPEN_STATES.includes(state) ? text(v.nextFollowUpOn) : null,
        note: text(v.note),
      })
      .subscribe({
        next: (saved) => {
          this.savingCard.set(false);
          this.prospect.set(saved);
          this.card.markAsPristine();
          this.selected.update((c) =>
            c && c.prospect
              ? { ...c, prospect: { ...c.prospect, name: saved.name, labName: saved.labName ?? null, prospectState: saved.prospectState, lostReason: saved.lostReason ?? null, nextFollowUpOn: saved.nextFollowUpOn ?? null } }
              : c,
          );
          this.toaster.show({ icon: 'check-mark', message: this.transloco.translate('portal.whatsapp.card.saved'), type: 'success' });
          this.loadChats(false);
        },
        error: (error: unknown) => {
          this.savingCard.set(false);
          if (error instanceof ApiError && error.status === 422) this.cardError.set(error.message);
        },
      });
  }

  protected saveAsProspect(): void {
    const chat = this.selected();
    if (!chat) return;
    this.api.saveProspect(chat._id).subscribe({
      next: (updated) => {
        this.selected.set(updated);
        this.loadProspect(updated.prospect?._id ?? null);
        this.toaster.show({ icon: 'user-add', message: this.transloco.translate('portal.whatsapp.card.savedAsProspect'), type: 'success' });
        this.loadChats(false);
      },
      error: (error: unknown) => {
        if (error instanceof ApiError && error.status === 422) this.cardError.set(error.message);
      },
    });
  }

  protected notAProspect(): void {
    const chat = this.selected();
    if (!chat) return;
    const madeByChat = chat.prospect?.channel === 'whatsapp';
    void this.confirm
      .ask({
        titleKey: 'portal.whatsapp.card.notProspectTitle',
        messageKey: madeByChat ? 'portal.whatsapp.card.notProspectMessageDelete' : 'portal.whatsapp.card.notProspectMessage',
        color: 'error',
        action: () => this.api.notProspect(chat._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.api.chat(chat._id).subscribe({ next: (updated) => this.onChat(updated) });
        this.loadChats(false);
      });
  }

  private stop(): void {
    if (this.listTimer) clearInterval(this.listTimer);
    if (this.chatTimer) clearInterval(this.chatTimer);
    this.listTimer = null;
    this.chatTimer = null;
  }
}
