import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { PrintService } from '@space/core-print';
import { LangService, localize } from '@space/core-translate';
import { ToastService } from '@space/ui';
import { Observable, catchError, forkJoin, map, of, shareReplay, switchMap, throwError } from 'rxjs';

import { AuthService } from '../../../core/auth/auth.service';
import { ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { VisitSettingsService } from '../../../core/settings/visit-settings';
import { FeaturesService } from '../../../core/system/features.service';
import { InvoicesApi, PaymentsApi } from '../../accounting/data-access/accounting.api';
import { LabProfileApi } from '../../lab-profile/data-access/lab-profile.api';
import { LabProfile } from '../../lab-profile/data-access/lab-profile.models';
import { VisitsApi } from '../data-access/visits.api';
import { InvoicePaperSettings, invoicePage } from './invoice-paper';
import { InvoiceSheet } from './invoice-sheet';
import { JobOrderSheet } from './job-order-sheet';
import { PrintLab } from './print-lab';

/** The lab profile's part of the header; null where this person may not read it. */
type LabHeader = Omit<PrintLab, 'name'> & { name: LabProfile['name'] | null };

/**
 * Prints a visit's job order and its client invoice — from the visit's menu,
 * and by themselves after a NEW visit is saved where the laboratory's visit
 * settings say so (`printJobOrderOnSave`, `printInvoiceOnSave`).
 *
 * Each reads the visit afresh (its items, its invoice and payments) so the
 * paper shows what the server holds, including a payment the save just took.
 * The job order goes to the report's printer (`report`), the invoice to the one
 * chosen for invoices (`invoice`) — in the desktop app with no dialog (D31).
 */
@Injectable({ providedIn: 'root' })
export class VisitDocumentsPrinter {
  private readonly printer = inject(PrintService);
  private readonly visits = inject(VisitsApi);
  private readonly invoices = inject(InvoicesApi);
  private readonly payments = inject(PaymentsApi);
  private readonly labProfile = inject(LabProfileApi);
  private readonly features = inject(FeaturesService);
  private readonly langService = inject(LangService);
  private readonly permissions = inject(PermissionsService);
  private readonly settings = inject(VisitSettingsService);
  private readonly paper = inject(InvoicePaperSettings);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly auth = inject(AuthService);

  private labHeader$: Observable<LabHeader> | null = null;

  /** May this person print the client's invoice? It reads the invoice. */
  canPrintInvoice(): boolean {
    return this.permissions.has(PERM.invoicesView);
  }

  /** After a NEW visit is saved: whatever the laboratory chose to print then. */
  afterCreate(visitId: ObjectId): void {
    this.settings.whenLoaded().subscribe((settings) => {
      if (settings.printJobOrderOnSave) this.jobOrder(visitId);
      if (settings.printInvoiceOnSave && this.canPrintInvoice()) this.invoice(visitId);
    });
  }

  jobOrder(visitId: ObjectId): void {
    forkJoin({
      visit: this.visits.get(visitId),
      items: this.visits.items(visitId),
      lab: this.lab(),
      settings: this.settings.whenLoaded(),
    }).subscribe({
      next: ({ visit, items, lab, settings }) =>
        this.printer.printComponent(JobOrderSheet, {
          inputs: {
            visit,
            items: items ?? [],
            lab,
            // Its tubes as they are drawn: one per section where the laboratory says so.
            bySection: settings.tubePerSection,
            printedBy: this.printedBy(),
            // "Remaining" prints for whoever may see the money, as the visit shows it.
            showMoney: this.permissions.hasAny([PERM.invoicesView, PERM.paymentsCreate]),
          },
          title: `job-order-${visit.code}`,
          // "Page 1 of 2" in the bottom margin, which is tall enough for it.
          page: { size: 'A4', margin: '8mm 8mm 12mm', pageNumbers: this.transloco.translate('lis.visitPrint.jobOrder.page') },
          // The bench's paper: on the report's printer.
          kind: 'report',
        }),
      error: () => this.failed('lis.visitPrint.jobOrder.failed'),
    });
  }

  invoice(visitId: ObjectId): void {
    this.visits
      .get(visitId)
      .pipe(
        switchMap((visit) => {
          const invoiceId = visit.invoice && typeof visit.invoice !== 'string' ? visit.invoice._id : visit.invoice;
          if (!invoiceId) return throwError(() => new Error('no invoice'));
          return forkJoin({
            visit: of(visit),
            items: this.visits.items(visitId),
            invoice: this.invoices.get(invoiceId),
            // Without `payments:view` the invoice's own paid and remaining still print.
            payments: this.payments.list({ columns: { invoice: invoiceId } }).pipe(
              map((page) => page?.items ?? []),
              catchError(() => of([])),
            ),
            lab: this.lab(),
            // Whether the lines print their prices (`invoiceHidePrices`) — read, not assumed.
            settings: this.settings.whenLoaded(),
          });
        }),
      )
      .subscribe({
        next: ({ visit, items, invoice, payments, lab, settings }) => {
          const paper = this.paper.paper();
          const lines = items ?? [];
          this.printer.printComponent(InvoiceSheet, {
            inputs: { visit, items: lines, invoice, payments, lab, paper, hidePrices: settings.invoiceHidePrices },
            title: `invoice-${invoice?.code || visit.code}`,
            page: invoicePage(paper, lines.length, payments.length),
            kind: 'invoice',
          });
        },
        error: () => this.failed('lis.visitPrint.invoice.failed'),
      });
  }

  /**
   * The laboratory's name and logo from `/init`, which everyone has; its
   * phone, address and tax number from the lab profile where this person may
   * read it. Read once per session.
   */
  private lab(): Observable<PrintLab> {
    this.labHeader$ ??= this.labProfile.get().pipe(
      map((profile) => ({
        name: profile.name ?? null,
        logo: profile.logo ?? null,
        phone: profile.phone ?? null,
        address: profile.address ?? null,
        taxNumber: profile.taxNumber ?? null,
      })),
      catchError(() => of<LabHeader>({ name: null, logo: null, phone: null, address: null, taxNumber: null })),
      shareReplay(1),
    );
    return this.labHeader$.pipe(
      map((profile) => {
        const tenant = this.features.init()?.tenant;
        const lang = this.langService.lang() as 'ar' | 'en';
        const name = localize(profile.name ?? tenant?.name ?? '', lang) || tenant?.code || '';
        return { ...profile, name, logo: profile.logo ?? tenant?.logo ?? null };
      }),
    );
  }

  /** The signed-in person's name in the page's language — "printed by". */
  private printedBy(): string | null {
    const user = this.auth.user();
    if (!user) return null;
    return localize(user.name, this.langService.lang() as 'ar' | 'en') || user.username || null;
  }

  private failed(key: string): void {
    this.toaster.show({ message: this.transloco.translate(key), icon: 'circle-error', type: 'error' });
  }
}
