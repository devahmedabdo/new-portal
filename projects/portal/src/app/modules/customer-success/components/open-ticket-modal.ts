import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ModalShell } from '@space-ui/modal';
import { Btn, Option, SaControl, Select, Selection, ToastService } from '@space-ui/ui';

import { Id, Uuid } from '../../../core/models/hd.models';
import { TICKET_CATEGORIES, TICKET_PRIORITIES } from '../../tickets/data-access/tickets.models';
import { CustomerSuccessApi } from '../data-access/customer-success.api';
import { CsSection } from '../data-access/customer-success.models';

export interface OpenTicketData {
  registerUuid: Uuid;
}

/**
 * Opens a ticket against this client.
 *
 * This is the ONLY way a ticket is created — the API has no create endpoint on
 * the tickets module, only `customer-success/open-ticket`, so every ticket in
 * the system starts from a client record.
 */
@Component({
  selector: 'app-open-ticket-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Btn,
    SaControl,
    Select,
    Option,
    Selection,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('hd.cs.actions.openTicket')" size="lg" variant="top">
        <form [formGroup]="form" (ngSubmit)="submit()" class="grid gap-4 sm:grid-cols-2">
          <sa-select formControlName="type" [required]="true" [label]="t('hd.cs.actions.fields.category')">
            @for (category of categories; track category) {
              <sa-option [value]="category" [label]="t('hd.tickets.category.' + category)"></sa-option>
            }
          </sa-select>

          <!--
            Sections come from the cache through the select. Its get_value
            output keeps a copy here because a section carries its own
            children, which is what the sub-section field below is built from.
          -->
          <sa-select
            formControlName="section"
            api="sections"
            (get_value)="sections.set($event ?? [])"
            [required]="true"
            [show_search]="true"
            [label]="t('hd.cs.actions.fields.section')"
          >
            @for (section of sections(); track section.id) {
              <sa-option [value]="section.id" [label]="section.name"></sa-option>
            }
          </sa-select>

          <!-- Only sections that have children ask for one. -->
          @if (subSections().length) {
            <sa-select formControlName="sub_section" [required]="true"
              [label]="t('hd.cs.actions.fields.subSection')">
              @for (sub of subSections(); track sub.id) {
                <sa-option [value]="sub.id" [label]="sub.name"></sa-option>
              }
            </sa-select>
          }

          <sa-select formControlName="priority" [required]="true" [label]="t('hd.cs.actions.fields.priority')">
            @for (priority of priorities; track priority) {
              <sa-option
                [value]="priority"
                [label]="t('hd.tickets.priority.' + priority) + ' — ' + t('hd.cs.actions.priorityHint.' + priority)"
              ></sa-option>
            }
          </sa-select>

          <sa-select
            #assignees
            class="sm:col-span-2"
            formControlName="assignee"
            api="users"
            [multiple]="true"
            [show_search]="true"
            [required]="true"
            [label]="t('hd.cs.actions.fields.assignee')"
          >
            @for (user of assignees.data(); track user.id) {
              <sa-option [value]="user.id" [label]="user.name"></sa-option>
            }
          </sa-select>

          <sa-control
            class="sm:col-span-2"
            type="textarea"
            [rows]="4"
            formControlName="comment"
            [label]="t('hd.cs.actions.fields.comment')"
            [placeholder]="t('hd.cs.actions.fields.commentPlaceholder')"
          ></sa-control>

          <sa-selection class="sm:col-span-2" formControlName="raise_tech" type="checkbox">
            {{ t('hd.cs.actions.fields.raiseTech') }}
          </sa-selection>
        </form>

        <div modalFooter class="flex justify-end">
          <sa-btn variant="primary" color="success" icon="coupon" [disabled]="form.invalid" [loading]="submitting()" (clicked)="submit()">
            {{ t('hd.cs.actions.openTicket') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class OpenTicketModal {
  protected readonly categories = TICKET_CATEGORIES;
  protected readonly priorities = TICKET_PRIORITIES;

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(CustomerSuccessApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly data = inject<OpenTicketData>(DIALOG_DATA);

  protected readonly submitting = signal(false);
  /** Filled by the section select — see the note in the template. */
  protected readonly sections = signal<CsSection[]>([]);

  protected readonly form = this.fb.group({
    type: this.fb.control<number | null>(null, Validators.required),
    section: this.fb.control<Id | null>(null, Validators.required),
    sub_section: this.fb.control<Id | null>(null),
    priority: this.fb.control<number | null>(null, Validators.required),
    assignee: this.fb.control<Id[]>([], Validators.required),
    comment: this.fb.control(''),
    raise_tech: this.fb.control(false),
  });

  private readonly sectionId = signal<Id | null>(null);

  /** Sub-sections of the chosen section, empty when it has none. */
  protected readonly subSections = computed(
    () => this.sections().find((section) => section.id === this.sectionId())?.childs ?? [],
  );

  constructor() {
    // Changing the section invalidates whichever sub-section was picked under
    // the previous one, and decides whether the field is required at all.
    this.form
      .get('section')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        this.sectionId.set(value);
        const sub = this.form.get('sub_section')!;
        sub.setValue(null);
        if (this.subSections().length) sub.addValidators(Validators.required);
        else sub.removeValidators(Validators.required);
        sub.updateValueAndValidity();
      });
  }

  protected submit(): void {
    if (this.submitting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    this.submitting.set(true);

    this.api
      .openTicket(this.data.registerUuid, {
        type: value.type!,
        section: value.section!,
        // Sent only when the section actually has sub-sections; the API reads
        // a stale id as a real one.
        sub_section: this.subSections().length ? value.sub_section : null,
        priority: value.priority!,
        assignee: value.assignee,
        raise_tech: value.raise_tech,
        comment: value.comment,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (log) => {
          this.submitting.set(false);
          this.toaster.show({
            message: this.transloco.translate('hd.cs.actions.ticketOpened'),
            icon: 'circle-check',
            type: 'success',
          });
          this.dialogRef.close(log ?? true);
        },
        error: () => this.submitting.set(false),
      });
  }
}
