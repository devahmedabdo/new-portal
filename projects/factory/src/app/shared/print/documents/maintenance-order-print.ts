import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';

import { MaintenanceOrderRow } from '../../../modules/maintenance/data-access/maintenance.models';
import { PrintSheet } from '../print-sheet';

/**
 * A work order, as the sheet that goes to the fitter and comes back signed.
 *
 * ## It prints in BOTH states, and they are different documents
 *
 * On a plan it is the instruction: the machine, the job, the parts to draw from
 * the store. On a completed order it is the record: what was actually done, the
 * hours, and what the parts cost at the price the ledger charged. The same
 * sheet serves both because that is how it is used — printed, carried to the
 * machine, written on, and filed.
 *
 * ## No customer block, because there is no customer
 *
 * Every other document here prints a party. This one is internal, so the head
 * of the sheet carries the MACHINE instead — which is the thing anybody reading
 * it needs to identify, and the thing the order is filed under.
 *
 * ## The costs are printed apart
 *
 * Parts, labour and the contractor's invoice answer different questions, and a
 * single total is the one figure nobody can act on. `partsCost` is what the
 * ledger charged at the moment of issue, not the catalogue price — a plan
 * therefore prints no parts cost at all rather than an estimate dressed as one.
 */
@Component({
  selector: 'app-maintenance-order-print',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, TranslocoDirective, LocalizedPipe, PrintSheet],
  template: `
    <app-print-sheet
      *transloco="let t"
      [title]="t('factory.print.maintenanceOrder')"
      [docCode]="doc().code"
      [docDate]="doc().scheduledFor ?? doc().completedAt ?? null"
    >
      @if (doc().maintenanceStatus === 'cancelled') {
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.cancelled') }}
        </p>
      } @else if (doc().maintenanceStatus !== 'completed') {
        <!-- Still a plan: the parts have not left the store, and nobody should
             read the sheet as a record of work done. -->
        <p class="mb-3 border border-black px-2 py-1 text-center text-[11px] font-bold uppercase">
          {{ t('factory.print.notCompleted') }}
        </p>
      }

      <div class="mb-3 flex items-start justify-between gap-6">
        <div class="min-w-0">
          <p class="text-[9px] uppercase opacity-60">{{ t('factory.print.machine') }}</p>
          <p class="text-[12px] font-bold">{{ doc().machine?.name | localized }}</p>
          @if (doc().machine?.code) {
            <p dir="ltr" class="font-mono text-[10px] opacity-70">{{ doc().machine?.code }}</p>
          }
        </div>

        <div class="shrink-0 text-end text-[10px]">
          <p class="text-[11px] font-semibold">
            {{ t('factory.maintenanceType.' + doc().maintenanceType) }}
            ·
            {{ t('factory.maintenancePriority.' + doc().priority) }}
          </p>
          @if (doc().scheduledFor) {
            <p>
              {{ t('factory.print.scheduledFor') }}:
              <span dir="ltr">{{ doc().scheduledFor | date: 'yyyy-MM-dd HH:mm' }}</span>
            </p>
          }
          @if (doc().completedAt) {
            <p>
              {{ t('factory.print.completedAt') }}:
              <span dir="ltr">{{ doc().completedAt | date: 'yyyy-MM-dd HH:mm' }}</span>
            </p>
          }
          @if (doc().downtimeEvent?.code) {
            <p>{{ t('factory.print.downtimeEvent') }}: {{ doc().downtimeEvent?.code }}</p>
          }
        </div>
      </div>

      <!-- The job, and then what was done about it. Two fields, never merged:
           one is written before the work and one after. -->
      <div class="mb-3 border-y border-black/20 py-2 text-[10px]">
        <p class="font-semibold">{{ t('factory.print.jobDescription') }}</p>
        <p>{{ doc().description }}</p>

        @if (doc().workPerformed) {
          <p class="mt-2 font-semibold">{{ t('factory.print.workPerformed') }}</p>
          <p>{{ doc().workPerformed }}</p>
        }
      </div>

      @if (doc().parts.length) {
        <table class="w-full border-collapse text-[10px]">
          <thead>
            <tr class="border-y border-black bg-black/5">
              <th class="px-1.5 py-1 text-start font-semibold">#</th>
              <th class="px-1.5 py-1 text-start font-semibold">{{ t('factory.print.item') }}</th>
              <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.quantity') }}</th>
              <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.unitPrice') }}</th>
              <th class="px-1.5 py-1 text-end font-semibold">{{ t('factory.print.lineTotal') }}</th>
            </tr>
          </thead>
          <tbody>
            @for (part of doc().parts; track $index) {
              <tr class="border-b border-black/15">
                <td class="px-1.5 py-1 align-top">{{ $index + 1 }}</td>
                <td class="px-1.5 py-1 align-top">
                  <span class="font-medium">
                    {{ part.item ? (part.item.name | localized) : '—' }}
                  </span>
                  @if (part.item?.code) {
                    <span dir="ltr" class="ms-1 font-mono opacity-60">{{ part.item?.code }}</span>
                  }
                  @if (part.notes) {
                    <span class="block opacity-70">{{ part.notes }}</span>
                  }
                </td>
                <td class="px-1.5 py-1 text-end align-top tabular-nums">
                  {{ part.quantity | number: '1.0-3' }}
                </td>
                <!-- Priced by the ledger when the parts were issued, so a plan
                     prints a dash rather than a guess. -->
                <td class="px-1.5 py-1 text-end align-top tabular-nums">
                  {{ part.unitCost ? (part.unitCost | number: '1.2-2') : '—' }}
                </td>
                <td class="px-1.5 py-1 text-end align-top tabular-nums">
                  {{ part.unitCost ? (part.quantity * part.unitCost | number: '1.2-2') : '—' }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      } @else {
        <p class="text-[10px] opacity-70">{{ t('factory.print.noParts') }}</p>
      }

      <div class="mt-3 flex justify-end">
        <table class="w-[80mm] text-[10px]">
          <tr>
            <td class="py-0.5">
              {{ t('factory.print.labour') }}
              <span class="opacity-60">
                ({{ doc().labourHours | number: '1.0-2' }} × {{ doc().labourRate | number: '1.2-2' }})
              </span>
            </td>
            <td class="py-0.5 text-end tabular-nums">{{ labour() | number: '1.2-2' }}</td>
          </tr>
          <tr>
            <td class="py-0.5">{{ t('factory.print.partsCost') }}</td>
            <td class="py-0.5 text-end tabular-nums">{{ doc().partsCost | number: '1.2-2' }}</td>
          </tr>
          @if (doc().externalCost) {
            <tr>
              <td class="py-0.5">{{ t('factory.print.externalCost') }}</td>
              <td class="py-0.5 text-end tabular-nums">
                {{ doc().externalCost | number: '1.2-2' }}
              </td>
            </tr>
          }
          <tr class="border-t-2 border-black font-bold">
            <td class="py-1">{{ t('factory.print.total') }}</td>
            <td class="py-1 text-end tabular-nums">{{ total() | number: '1.2-2' }}</td>
          </tr>
        </table>
      </div>

      @if (doc().notes) {
        <p class="mt-3 text-[10px] opacity-80">{{ doc().notes }}</p>
      }

      <div class="mt-10 flex justify-between gap-8 text-[10px]">
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signatureTechnician') }}
        </div>
        <div class="w-[55mm] border-t border-black pt-1 text-center">
          {{ t('factory.print.signatureApproval') }}
        </div>
      </div>
    </app-print-sheet>
  `,
})
export class MaintenanceOrderPrint {
  readonly doc = input.required<MaintenanceOrderRow>();

  protected readonly labour = computed(() => {
    const order = this.doc();
    return Math.round((order.labourHours ?? 0) * (order.labourRate ?? 0) * 100) / 100;
  });

  protected readonly total = computed(() => {
    const order = this.doc();
    return (
      Math.round(
        (this.labour() + (order.partsCost ?? 0) + (order.externalCost ?? 0)) * 100,
      ) / 100
    );
  });
}
