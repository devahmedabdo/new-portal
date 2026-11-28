import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { LangService } from '@space/core-translate';
import { Alert, Btn, Icon, Loading, SaControl } from '@space/ui';

import { PatientAccessApi } from '../data-access/patient-access.api';
import {
  HOME_VISIT_PERIODS,
  HomeVisitBooked,
  HomeVisitOffer,
  HomeVisitPeriod,
  PatientLab,
  labFromHost,
} from '../data-access/patient-access.models';
import { PAGE_HOST } from '../data-access/page-host';
import { PatientSessionStore } from '../data-access/patient-session';
import { PatientFrame } from '../shared/patient-frame';
import { asciiDigits, bookingDays, canLocate, localDay, mapEmbedUrl, shrinkPhoto } from './home-visit.helpers';

/** Where finding the phone's location stands. */
type Locating = 'idle' | 'locating' | 'found' | 'denied' | 'failed';

interface FoundPoint {
  lat: number;
  lng: number;
  accuracy: number | null;
}

/**
 * `/patient/home-visit?lab=<code>` — a patient books a home visit (the owner,
 * 2026-11-28): where, when, who, and what for.
 *
 * WHERE comes from the phone when the patient lets it — the point, the address
 * the map has there (asked of our server, which asks OpenStreetMap), and a map
 * to check the pin — and is always typed when it does not: the building, the
 * floor and a landmark are what a driver needs, and no map knows them.
 *
 * WHEN is a day and a part of the day; the laboratory agrees the hour on the
 * phone. WHAT FOR is a photo of the doctor's prescription, or the tests in the
 * patient's words.
 *
 * Nothing here is a patient record: it is a request the laboratory calls back
 * about, which is also how it knows the number is real.
 */
@Component({
  selector: 'app-patient-home-visit-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ReactiveFormsModule, RouterLink, Alert, Btn, Icon, Loading, SaControl, PatientFrame],
  templateUrl: './patient-home-visit-page.html',
})
export class PatientHomeVisitPage {
  private readonly api = inject(PatientAccessApi);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);
  private readonly lang = inject(LangService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly sessions = inject(PatientSessionStore);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  /** The laboratory whose own host this is — null on the lab app's. */
  private readonly hostLab = labFromHost(inject(PAGE_HOST));

  protected readonly lab = signal<PatientLab | null>(null);
  protected readonly offer = signal<HomeVisitOffer | null>(null);
  protected readonly loadingLab = signal(true);
  /** The laboratory takes no home visits here (or there is none): the page says so. */
  protected readonly notOffered = signal(false);
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly booked = signal<HomeVisitBooked | null>(null);

  protected readonly locatable = canLocate(this.document.defaultView as (Window & typeof globalThis) | null);
  protected readonly locating = signal<Locating>('idle');
  protected readonly point = signal<FoundPoint | null>(null);
  /** The address fields were filled from the map — its data needs its credit beside them. */
  protected readonly attribution = signal('');

  protected readonly photo = signal<string | null>(null);
  protected readonly photoBusy = signal(false);
  protected readonly photoError = signal(false);

  protected readonly periods = HOME_VISIT_PERIODS;
  protected readonly days = bookingDays(new Date(), this.lang.lang());

  protected readonly form = new FormGroup({
    address: new FormGroup({
      line: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(3)] }),
      area: new FormControl('', { nonNullable: true }),
      building: new FormControl('', { nonNullable: true }),
      floor: new FormControl('', { nonNullable: true }),
      apartment: new FormControl('', { nonNullable: true }),
      landmark: new FormControl('', { nonNullable: true }),
    }),
    preferredDate: new FormControl(localDay(new Date()), { nonNullable: true, validators: [Validators.required] }),
    preferredPeriod: new FormControl<HomeVisitPeriod>('morning', { nonNullable: true }),
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(2)] }),
    phone: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(5)] }),
    persons: new FormControl(1, { nonNullable: true }),
    tests: new FormControl('', { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true }),
    /** No person sees this field; a bot that fills every field fills it. */
    website: new FormControl('', { nonNullable: true }),
  });

  /** What the sticky bar repeats above its button: the day and the part of it. */
  protected readonly chosenDay = signal(this.days[0]);
  protected readonly chosenPeriod = signal<HomeVisitPeriod>('morning');
  protected readonly persons = signal(1);

  protected readonly mapUrl = computed<SafeResourceUrl | null>(() => {
    const at = this.point();
    // Numbers only go into it (`mapEmbedUrl`), so the frame's address can be trusted.
    return at ? this.sanitizer.bypassSecurityTrustResourceUrl(mapEmbedUrl(at.lat, at.lng)) : null;
  });

  /** `?lab=` for the way back, on the lab app's host; nothing on the laboratory's own. */
  protected readonly labQuery = computed((): Record<string, string> => {
    const lab = this.lab();
    return this.hostLab || !lab ? {} : { lab: lab.code };
  });

  /** Signed in on this phone to this laboratory: the way back is to the results list. */
  protected readonly signedInHere = computed(() => {
    const session = this.sessions.session();
    const lab = this.lab();
    return !!session && !!lab && session.lab.code === lab.code;
  });

  /** Where the frame's back button, and "back" under a booking, go. */
  protected readonly backTo = computed(() =>
    this.signedInHere() ? { link: ['/patient/results'] } : { link: ['/patient'], query: this.labQuery() },
  );

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((query) => {
      const code = (query.get('lab') ?? this.hostLab ?? '').trim().toLowerCase();
      if (code) this.openLab(code);
      else {
        this.loadingLab.set(false);
        this.notOffered.set(true);
      }
    });
  }

  // ── Where ─────────────────────────────────────────────────────────────────

  /** The phone's location, then the address the map has there — each field only if still empty or ours. */
  protected locate(): void {
    const geo = this.document.defaultView?.navigator.geolocation;
    if (!geo || this.locating() === 'locating') return;
    this.locating.set('locating');
    geo.getCurrentPosition(
      (position) => {
        const at = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: Number.isFinite(position.coords.accuracy) ? Math.round(position.coords.accuracy) : null,
        };
        this.point.set(at);
        this.locating.set('found');
        this.fillAddress(at);
      },
      (failure) => this.locating.set(failure.code === failure.PERMISSION_DENIED ? 'denied' : 'failed'),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 },
    );
  }

  protected forgetPoint(): void {
    this.point.set(null);
    this.attribution.set('');
    this.locating.set('idle');
  }

  private fillAddress(at: FoundPoint): void {
    const lang = this.lang.lang() === 'en' ? 'en' : 'ar';
    this.api.geocode(at.lat, at.lng, lang).subscribe({
      next: (answer) => {
        const found = answer.address;
        if (!found) return;
        const address = this.form.controls.address.controls;
        // Never over what the patient typed: a field is filled only while empty.
        if (!address.line.value.trim()) address.line.setValue([found.line, found.city].filter(Boolean).join('، '));
        if (!address.area.value.trim() && found.area) address.area.setValue(found.area);
        this.attribution.set(answer.attribution);
      },
      // The point is kept, and the address is typed: the form always allowed that.
      error: () => undefined,
    });
  }

  // ── When, who ─────────────────────────────────────────────────────────────

  protected pickDay(value: string): void {
    this.form.controls.preferredDate.setValue(value);
    this.chosenDay.set(this.days.find((day) => day.value === value) ?? this.days[0]);
  }

  protected pickPeriod(period: HomeVisitPeriod): void {
    this.form.controls.preferredPeriod.setValue(period);
    this.chosenPeriod.set(period);
  }

  protected step(by: number): void {
    const next = Math.min(10, Math.max(1, this.persons() + by));
    this.persons.set(next);
    this.form.controls.persons.setValue(next);
  }

  // ── What for ──────────────────────────────────────────────────────────────

  protected async choosePhoto(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.photoError.set(false);
    if (!file.type.startsWith('image/')) {
      this.photoError.set(true);
      return;
    }
    this.photoBusy.set(true);
    try {
      this.photo.set(await shrinkPhoto(file));
    } catch {
      this.photoError.set(true);
    } finally {
      this.photoBusy.set(false);
    }
  }

  protected removePhoto(): void {
    this.photo.set(null);
  }

  // ── Sending ───────────────────────────────────────────────────────────────

  protected submit(): void {
    const lab = this.lab();
    if (!lab || this.busy()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set(this.transloco.translate('patientAccess.homeVisit.incomplete'));
      this.document.querySelector('[data-home-visit-form] .ng-invalid input, [data-home-visit-form] .ng-invalid textarea')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      return;
    }
    const v = this.form.getRawValue();
    const at = this.point();
    this.busy.set(true);
    this.error.set('');
    this.api
      .bookHomeVisit({
        lab: lab.code,
        name: v.name.trim(),
        phone: asciiDigits(v.phone).trim(),
        persons: v.persons,
        address: {
          line: v.address.line.trim(),
          area: v.address.area.trim(),
          building: v.address.building.trim(),
          floor: v.address.floor.trim(),
          apartment: v.address.apartment.trim(),
          landmark: v.address.landmark.trim(),
        },
        location: at ? { lat: at.lat, lng: at.lng, accuracy: at.accuracy } : null,
        preferredDate: v.preferredDate,
        preferredPeriod: v.preferredPeriod,
        tests: v.tests.trim(),
        notes: v.notes.trim(),
        prescription: this.photo(),
        lang: this.lang.lang() === 'en' ? 'en' : 'ar',
        website: v.website,
      })
      .subscribe({
        next: (booked) => {
          this.busy.set(false);
          this.booked.set(booked);
          this.document.defaultView?.scrollTo?.({ top: 0, behavior: 'smooth' });
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.error.set(this.message(error));
        },
      });
  }

  /** Another booking — a second address, another family member's day. Who and where stay. */
  protected again(): void {
    this.booked.set(null);
    this.photo.set(null);
    this.form.controls.tests.reset('');
    this.form.controls.notes.reset('');
  }

  protected periodOf(value: string): string {
    return this.transloco.translate(`patientAccess.homeVisit.periods.${value}`);
  }

  protected dayLabel(value: string): string {
    const day = this.days.find((d) => d.value === value);
    if (!day) return value;
    if (day.relative) return this.transloco.translate(`patientAccess.homeVisit.${day.relative}`);
    return `${day.weekday} ${day.day} ${day.month}`;
  }

  protected money(offer: HomeVisitOffer): string {
    return this.lang.lang() === 'en' ? offer.money.en : offer.money.ar;
  }

  private openLab(code: string): void {
    this.loadingLab.set(true);
    this.api.lab(code).subscribe({
      next: (context) => {
        this.lab.set(context.lab);
        this.offer.set(context.homeVisit ?? null);
        this.notOffered.set(!context.homeVisit);
        this.loadingLab.set(false);
        // Signed in on this phone to this laboratory: the name is already known.
        const session = this.sessions.session();
        if (session?.lab.code === context.lab.code && session.patients[0] && !this.form.controls.name.value) {
          this.form.controls.name.setValue(session.patients[0].name);
        }
      },
      error: (error: unknown) => {
        this.loadingLab.set(false);
        this.notOffered.set(true);
        this.error.set(this.message(error));
      },
    });
  }

  /** The server's words — already in this page's language — else a plain "it did not work". */
  private message(error: unknown): string {
    if (error instanceof ApiError && error.message && error.status !== 0) return error.message;
    return this.transloco.translate(error instanceof ApiError && error.status === 0 ? 'errors.network' : 'common.error');
  }
}
