import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  WritableSignal,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormArray, FormControl, FormGroup, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { DatePipe } from '@angular/common';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { Alert, Btn, Card, Icon, Option, SaControl, Select, Selection, ToastService, Uploader } from '@space/ui';
import { MAX_INLINE_IMAGE_MB, inlineImagesAsPicked, storedImage } from '@lab-shared/reports';
import { catchError, debounceTime, filter, map, of, startWith, switchMap, tap } from 'rxjs';

import { PERM } from '../../core/permissions/perm-keys';
import { LabSiteApi } from './data-access/lab-site.api';
import {
  LabSiteContent,
  LabSiteSection,
  LabSiteSectionType,
  LabSiteView,
  MAX_FEATURED_TESTS,
  MAX_SITE_ITEMS,
  MAX_SITE_PHONES,
  MAX_SITE_SECTIONS,
  SITE_ACCENTS,
  SITE_ICONS,
  SITE_SECTION_TYPES,
  SiteAccent,
  SiteIcon,
} from './data-access/lab-site.models';

/** The record behind the form — FormStore exposes the form, not the row. */
interface SiteHolder {
  row: WritableSignal<LabSiteView | null>;
}
const SITE_HOLDER = new InjectionToken<SiteHolder>('SITE_HOLDER');

/** https only, as the server checks it: a map or a social link. */
const HTTPS = /^$|^https:\/\/\S+$/i;

/**
 * *Lab website* (`/lab-site`) — the laboratory's own page on the internet, at
 * `<its service code>.spacea.dev`. The top of the page (a line under the name, a
 * cover photo, contacts, home visits) and then the lab's own SECTIONS, in the order
 * it puts them: text with a picture, cards with icons, the tests it chooses to show
 * (never the whole catalogue — the owner, 2026-11-25), packages with prices,
 * questions, its branches. Its name, logo and branch records come from the lab profile
 * and Branches — written once, shown everywhere.
 *
 * The draft saves like any form; *Publish* puts the SAVED page online. The preview
 * beside the form is the very page, drawn by the server from what is on the form now.
 */
@Component({
  selector: 'app-lab-site-page',
  templateUrl: './lab-site-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    HasPermDirective,
    LocalizedPipe,
    DatePipe,
    Card,
    Alert,
    Btn,
    Icon,
    SaControl,
    Select,
    Option,
    Selection,
    Uploader,
    Form,
    FormSaveBar,
  ],
  providers: [
    { provide: SITE_HOLDER, useFactory: (): SiteHolder => ({ row: signal(null) }) },
    provideFormStore<LabSiteView, LabSiteView>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          lang: fb.control<'ar' | 'en'>('ar'),
          tagline: fb.control('', Validators.maxLength(140)),
          accent: fb.control<SiteAccent>('blue'),
          cover: fb.control(''),
          phones: fb.array<FormGroup>([]),
          whatsapp: fb.control('', Validators.maxLength(30)),
          email: fb.control('', Validators.email),
          facebook: fb.control('', Validators.pattern(HTTPS)),
          instagram: fb.control('', Validators.pattern(HTTPS)),
          mapUrl: fb.control('', Validators.pattern(HTTPS)),
          hours: fb.control('', Validators.maxLength(200)),
          homeVisits: fb.group({ enabled: fb.control(false), note: fb.control('', Validators.maxLength(200)) }),
          sections: fb.array<FormGroup>([]),
          branches: fb.array<FormGroup>([]),
        });
      },
      load: () => {
        const holder = inject(SITE_HOLDER);
        return inject(LabSiteApi)
          .get()
          .pipe(tap((row) => holder.row.set(row)));
      },
      toForm: (row) => {
        const c = row.content;
        return {
          lang: c.lang,
          tagline: c.tagline,
          accent: c.accent,
          cover: c.cover,
          whatsapp: c.whatsapp,
          email: c.email,
          facebook: c.facebook,
          instagram: c.instagram,
          mapUrl: c.mapUrl,
          hours: c.hours,
          homeVisits: c.homeVisits,
        };
      },
      submit: (value) => {
        const holder = inject(SITE_HOLDER);
        return inject(LabSiteApi)
          .save(contentOf(value as Record<string, any>))
          .pipe(tap((row) => holder.row.set(row)));
      },
      successToastKey: 'lis.labSite.saved',
      embedded: true,
    }),
  ],
})
export class LabSitePage {
  protected readonly PERM = PERM;
  protected readonly MAX_PHONES = MAX_SITE_PHONES;
  protected readonly MAX_SECTIONS = MAX_SITE_SECTIONS;
  protected readonly MAX_ITEMS = MAX_SITE_ITEMS;
  protected readonly MAX_TESTS = MAX_FEATURED_TESTS;
  protected readonly MAX_IMAGE_MB = MAX_INLINE_IMAGE_MB;
  protected readonly storedImage = storedImage;
  protected readonly accents = Object.entries(SITE_ACCENTS) as [SiteAccent, string][];
  protected readonly icons = SITE_ICONS;
  protected readonly sectionTypes = SITE_SECTION_TYPES;

  protected readonly store = inject(FormStoreProvider) as FormStore<LabSiteView, LabSiteView>;
  protected readonly form = this.store.form;
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly holder = inject(SITE_HOLDER);
  private readonly api = inject(LabSiteApi);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private seeded = false;

  protected readonly row = this.holder.row;
  protected readonly busy = signal<'publish' | 'unpublish' | null>(null);
  protected readonly previewHtml = signal<SafeHtml | null>(null);
  protected readonly previewing = signal(false);
  /** Each tests section's search box, by section id. */
  protected readonly testSearch = signal<Record<string, string>>({});

  protected readonly value = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue() as Record<string, any>),
    ),
    { initialValue: this.form.getRawValue() as Record<string, any> },
  );
  protected readonly dirty = toSignal(this.form.valueChanges.pipe(map(() => this.form.dirty)), { initialValue: false });
  /** On the internet now: published, and not stopped by the platform. */
  protected readonly live = computed(() => this.row()?.siteState === 'published' && !this.row()?.held);
  /** A page has one branches section at most: its records are one list. */
  protected readonly hasBranchesSection = computed(() => (this.value()['sections'] ?? []).some((s: { type: string }) => s.type === 'branches'));

  protected get phones(): FormArray<FormGroup> {
    return this.form.get('phones') as FormArray<FormGroup>;
  }
  protected get sections(): FormArray<FormGroup> {
    return this.form.get('sections') as FormArray<FormGroup>;
  }
  protected get branchControls(): FormArray<FormGroup> {
    return this.form.get('branches') as FormArray<FormGroup>;
  }
  protected itemsOf(index: number): FormArray<FormGroup> {
    return this.sections.at(index).get('items') as FormArray<FormGroup>;
  }
  protected typeOf(index: number): LabSiteSectionType {
    return this.sections.at(index)?.get('type')?.value as LabSiteSectionType;
  }

  constructor() {
    inlineImagesAsPicked(this.form, this.destroyRef);

    // The arrays cannot be patched into; seeded once from the loaded row, which is then the clean state.
    effect(() => {
      if (this.seeded || this.store.status() !== 'loaded') return;
      const row = this.row();
      if (!row) return;
      this.seeded = true;
      this.seed(row);
      this.store.markSaved();
      this.refreshPreview();
    });

    // The preview follows the form, a moment after typing stops.
    this.form.valueChanges
      .pipe(
        filter(() => this.seeded),
        debounceTime(900),
        tap(() => this.previewing.set(true)),
        switchMap(() => this.api.preview(contentOf(this.form.getRawValue() as Record<string, any>)).pipe(catchError(() => of(null)))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((answer) => this.showPreview(answer));
  }

  protected refreshPreview(): void {
    this.previewing.set(true);
    this.api
      .preview(contentOf(this.form.getRawValue() as Record<string, any>))
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((answer) => this.showPreview(answer));
  }

  protected pickAccent(accent: SiteAccent): void {
    this.form.get('accent')?.setValue(accent);
    this.form.get('accent')?.markAsDirty();
  }

  /** `''` is how the API is told there is no picture. */
  protected clearImage(control: AbstractControl | null): void {
    control?.setValue('');
    control?.markAsDirty();
  }

  // ── phones ───────────────────────────────────────────────────────────────
  protected addPhone(): void {
    if (this.phones.length >= MAX_SITE_PHONES) return;
    this.phones.push(this.fb.group({ value: this.fb.control('', [Validators.maxLength(30), Validators.pattern(/^$|^[+\d][\d\s()-]{5,29}$/)]) }));
    this.phones.markAsDirty();
  }
  protected removePhone(index: number): void {
    this.phones.removeAt(index);
    this.phones.markAsDirty();
  }

  // ── sections ─────────────────────────────────────────────────────────────
  protected addSection(type: LabSiteSectionType): void {
    if (this.sections.length >= MAX_SITE_SECTIONS || (type === 'branches' && this.hasBranchesSection())) return;
    const lang = this.value()['lang'] === 'en' ? 'en' : 'ar';
    const title = this.transloco.translate(`lis.labSite.newSection.${type}`, {}, lang);
    const id = `${type}-${Math.random().toString(36).slice(2, 8)}`;
    const blank: Record<LabSiteSectionType, LabSiteSection> = {
      text: { type: 'text', id, title, body: '', image: '' },
      cards: { type: 'cards', id, title, items: [{ icon: 'check', title: '', text: '' }] },
      tests: { type: 'tests', id, title, testIds: [], showPrices: false },
      packages: { type: 'packages', id, title, items: [{ name: '', includes: '', price: null, oldPrice: null }] },
      faq: { type: 'faq', id, title, items: [{ q: '', a: '' }] },
      branches: { type: 'branches', id, title },
    };
    this.sections.push(this.sectionGroup(blank[type]));
    this.sections.markAsDirty();
  }
  protected removeSection(index: number): void {
    this.sections.removeAt(index);
    this.sections.markAsDirty();
  }
  protected moveSection(index: number, by: -1 | 1): void {
    const to = index + by;
    if (to < 0 || to >= this.sections.length) return;
    const group = this.sections.at(index);
    this.sections.removeAt(index, { emitEvent: false });
    this.sections.insert(to, group);
    this.sections.markAsDirty();
  }

  protected addItem(index: number): void {
    const items = this.itemsOf(index);
    if (items.length >= MAX_SITE_ITEMS) return;
    const type = this.typeOf(index);
    items.push(type === 'cards' ? this.cardItem() : type === 'packages' ? this.packageItem() : this.faqItem());
    items.markAsDirty();
  }
  protected removeItem(index: number, item: number): void {
    this.itemsOf(index).removeAt(item);
    this.itemsOf(index).markAsDirty();
  }

  // ── a tests section: the ones the lab chooses ────────────────────────────
  protected chosenOf(index: number): string[] {
    return (this.sections.at(index)?.get('testIds')?.value as string[]) ?? [];
  }
  protected setSearch(sectionId: string, text: string): void {
    this.testSearch.update((all) => ({ ...all, [sectionId]: text }));
  }
  /** The chosen first, then the rest matching the search (at most 60 offered at once). */
  protected testsFor(index: number) {
    const id = this.sections.at(index)?.get('id')?.value as string;
    const q = (this.testSearch()[id] ?? '').trim().toLowerCase();
    const chosen = new Set(this.chosenOf(index));
    const all = this.row()?.tests ?? [];
    const picked = all.filter((t) => chosen.has(t.id));
    const rest = all.filter((t) => !chosen.has(t.id) && (!q || `${t.name} ${t.category}`.toLowerCase().includes(q))).slice(0, 60);
    return [...picked, ...rest];
  }
  protected toggleTest(index: number, testId: string): void {
    const control = this.sections.at(index).get('testIds') as FormControl<string[]>;
    const now = control.value ?? [];
    if (now.includes(testId)) control.setValue(now.filter((x) => x !== testId));
    else if (now.length < MAX_FEATURED_TESTS) control.setValue([...now, testId]);
    control.markAsDirty();
  }

  // ── branches ─────────────────────────────────────────────────────────────
  protected branchName(index: number) {
    const id = this.branchControls.at(index)?.get('branchId')?.value;
    return this.row()?.branches.find((b) => b._id === id)?.name ?? { ar: '', en: '' };
  }
  protected branchAddress(index: number): string {
    const id = this.branchControls.at(index)?.get('branchId')?.value;
    return this.row()?.branches.find((b) => b._id === id)?.address ?? '';
  }

  // ── publishing ───────────────────────────────────────────────────────────
  /** Publishes what is SAVED: with unsaved changes, the button is not offered (save first). */
  protected publish(): void {
    if (this.form.dirty || this.busy() || this.row()?.held) return;
    this.busy.set('publish');
    this.api
      .publish()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          this.row.set(row);
          this.busy.set(null);
          this.toaster.show({ icon: 'circle-check', type: 'success', message: this.transloco.translate('lis.labSite.published') });
        },
        error: () => this.busy.set(null),
      });
  }

  protected unpublish(): void {
    if (this.busy()) return;
    this.busy.set('unpublish');
    this.api
      .unpublish()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          this.row.set(row);
          this.busy.set(null);
          this.toaster.show({ icon: 'circle-check', type: 'info', message: this.transloco.translate('lis.labSite.unpublishedToast') });
        },
        error: () => this.busy.set(null),
      });
  }

  private showPreview(answer: { html: string } | null): void {
    this.previewing.set(false);
    // The server's own render, every value escaped there, shown in a sandbox with no scripts.
    if (answer) this.previewHtml.set(this.sanitizer.bypassSecurityTrustHtml(answer.html));
  }

  // ── building the form from the row ───────────────────────────────────────
  private seed(row: LabSiteView): void {
    const c = row.content;
    this.phones.clear();
    for (const phone of c.phones) {
      this.phones.push(this.fb.group({ value: this.fb.control(phone, [Validators.maxLength(30), Validators.pattern(/^$|^[+\d][\d\s()-]{5,29}$/)]) }));
    }
    this.sections.clear();
    for (const section of c.sections) this.sections.push(this.sectionGroup(section));
    // Every active branch, with what the page adds to it (shown by default).
    this.branchControls.clear();
    const extras = new Map(c.branches.map((b) => [b.branchId, b]));
    for (const branch of row.branches.filter((b) => b.isActive)) {
      const extra = extras.get(branch._id);
      this.branchControls.push(
        this.fb.group({
          branchId: this.fb.control(branch._id),
          show: this.fb.control(extra?.show ?? true),
          hours: this.fb.control(extra?.hours ?? '', Validators.maxLength(120)),
          mapUrl: this.fb.control(extra?.mapUrl ?? '', Validators.pattern(HTTPS)),
        }),
      );
    }
  }

  private sectionGroup(s: LabSiteSection): FormGroup {
    const base = {
      type: this.fb.control(s.type),
      id: this.fb.control(s.id),
      title: this.fb.control(s.title, Validators.maxLength(80)),
    };
    switch (s.type) {
      case 'text':
        return this.fb.group({ ...base, body: this.fb.control(s.body, Validators.maxLength(2000)), image: this.fb.control(s.image) });
      case 'cards':
        return this.fb.group({ ...base, items: this.fb.array(s.items.map((i) => this.cardItem(i))) });
      case 'tests':
        return this.fb.group({ ...base, testIds: this.fb.control<string[]>(s.testIds), showPrices: this.fb.control(s.showPrices) });
      case 'packages':
        return this.fb.group({ ...base, items: this.fb.array(s.items.map((i) => this.packageItem(i))) });
      case 'faq':
        return this.fb.group({ ...base, items: this.fb.array(s.items.map((i) => this.faqItem(i))) });
      case 'branches':
        return this.fb.group(base);
    }
  }

  private cardItem(i?: { icon: SiteIcon; title: string; text: string }): FormGroup {
    return this.fb.group({
      icon: this.fb.control<SiteIcon>(i?.icon ?? 'check'),
      title: this.fb.control(i?.title ?? '', [Validators.required, Validators.maxLength(60)]),
      text: this.fb.control(i?.text ?? '', Validators.maxLength(240)),
    });
  }
  private packageItem(i?: { name: string; includes: string; price: number | null; oldPrice: number | null }): FormGroup {
    return this.fb.group({
      name: this.fb.control(i?.name ?? '', [Validators.required, Validators.maxLength(80)]),
      includes: this.fb.control(i?.includes ?? '', Validators.maxLength(500)),
      price: this.fb.control<number | null>(i?.price ?? null, Validators.min(0)),
      oldPrice: this.fb.control<number | null>(i?.oldPrice ?? null, Validators.min(0)),
    });
  }
  private faqItem(i?: { q: string; a: string }): FormGroup {
    return this.fb.group({
      q: this.fb.control(i?.q ?? '', [Validators.required, Validators.maxLength(200)]),
      a: this.fb.control(i?.a ?? '', Validators.maxLength(800)),
    });
  }
}

/** The form as the API reads it (`labSiteContentSchema`): trimmed, empty rows dropped. */
export function contentOf(v: Record<string, any>): LabSiteContent {
  const s = (x: unknown) => String(x ?? '').trim();
  const n = (x: unknown) => (x === '' || x === null || x === undefined || Number.isNaN(Number(x)) ? null : Math.max(0, Number(x)));
  const image = (x: unknown) => (typeof x === 'string' ? x : '');
  const sections: LabSiteSection[] = (v['sections'] ?? []).map((raw: Record<string, any>): LabSiteSection => {
    const base = { id: s(raw['id']), title: s(raw['title']) };
    switch (raw['type'] as LabSiteSectionType) {
      case 'text':
        return { type: 'text', ...base, body: s(raw['body']), image: image(raw['image']) };
      case 'cards':
        return {
          type: 'cards',
          ...base,
          items: (raw['items'] ?? []).map((i: any) => ({ icon: i.icon ?? 'check', title: s(i.title), text: s(i.text) })).filter((i: { title: string }) => i.title),
        };
      case 'tests':
        return { type: 'tests', ...base, testIds: [...(raw['testIds'] ?? [])], showPrices: Boolean(raw['showPrices']) };
      case 'packages':
        return {
          type: 'packages',
          ...base,
          items: (raw['items'] ?? [])
            .map((i: any) => ({ name: s(i.name), includes: s(i.includes), price: n(i.price), oldPrice: n(i.oldPrice) }))
            .filter((i: { name: string }) => i.name),
        };
      case 'faq':
        return { type: 'faq', ...base, items: (raw['items'] ?? []).map((i: any) => ({ q: s(i.q), a: s(i.a) })).filter((i: { q: string }) => i.q) };
      default:
        return { type: 'branches', ...base };
    }
  });
  return {
    lang: v['lang'] === 'en' ? 'en' : 'ar',
    tagline: s(v['tagline']),
    accent: (v['accent'] as SiteAccent) ?? 'blue',
    cover: image(v['cover']),
    phones: (v['phones'] ?? []).map((p: Record<string, unknown>) => s(p['value'])).filter(Boolean),
    whatsapp: s(v['whatsapp']).replace(/\D/g, ''),
    email: s(v['email']),
    facebook: s(v['facebook']),
    instagram: s(v['instagram']),
    mapUrl: s(v['mapUrl']),
    hours: s(v['hours']),
    homeVisits: { enabled: Boolean(v['homeVisits']?.enabled), note: s(v['homeVisits']?.note) },
    sections,
    branches: (v['branches'] ?? []).map((b: Record<string, unknown>) => ({
      branchId: String(b['branchId']),
      show: Boolean(b['show']),
      hours: s(b['hours']),
      mapUrl: s(b['mapUrl']),
    })),
  };
}
