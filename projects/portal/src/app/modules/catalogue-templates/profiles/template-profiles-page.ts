import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { TemplateProfilesApi } from '../data-access/catalogue-templates.api';
import { TemplateProfileRow } from '../data-access/catalogue-templates.models';
import { TemplateProfileFormModal } from './template-profile-form-modal';

/**
 * Catalogue template — reference profiles (`/catalogue-templates/profiles`).
 *
 * A profile is the "who is this patient" half of result flagging: gender, age
 * band, pregnancy, cycle phase. A parameter's reference interval is attached to
 * one, and at result time the most SPECIFIC profile matching the patient and the
 * visit context wins.
 *
 * That makes an unconditioned profile a fallback rather than an override — it
 * matches everyone, and anything more specific beats it. Ordering by how narrow
 * a profile is, which the summary column shows, is therefore the useful reading
 * of this list.
 */
@Component({
  selector: 'app-template-profiles-page',
  templateUrl: './template-profiles-page.html',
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
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<TemplateProfileRow>({
      fetch: (query) => inject(TemplateProfilesApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'portal.catalogue.profiles.fields.name', fixed: true },
        { key: 'code', labelKey: 'portal.catalogue.fields.code' },
        { key: 'conditions', labelKey: 'portal.catalogue.profiles.fields.conditions' },
        { key: 'isActive', labelKey: 'portal.catalogue.fields.isActive' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.catalogue.profiles.searchPlaceholder' },
      filter: { active: true, columns: ['isActive', 'status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.catalogue.profiles.emptyTitle',
          descriptionKey: 'portal.catalogue.profiles.emptyHint',
          actions: [
            {
              labelKey: 'portal.catalogue.profiles.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.catalogueCreate,
              run: () =>
                inject(ModalService).open(
                  TemplateProfileFormModal,
                  { data: { value: 'new' } },
                  'top',
                ),
            },
          ],
        },
        filtered: {
          titleKey: 'portal.catalogue.profiles.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TemplateProfilesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(TemplateProfilesApi);
  private readonly store = injectDataTable<TemplateProfileRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?profile=new` or `?profile=<id>`. */
  protected readonly profileRoute = injectModalHost().bind({
    param: 'profile',
    open: (value: unknown) => {
      const ref = this.modalService.open(TemplateProfileFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /**
   * A one-line reading of when this profile applies.
   *
   * An empty list is not a gap — it is the fallback profile, the one that
   * matches any patient when nothing narrower does, so it is labelled as such
   * rather than shown as a dash.
   */
  protected conditionSummary(row: TemplateProfileRow): string[] {
    const c = row.conditions ?? {};
    const parts: string[] = [];

    if (c.gender && c.gender !== 'any') {
      parts.push(this.transloco.translate(`portal.catalogue.gender.${c.gender}`));
    }
    if (c.age && (c.age.from != null || c.age.to != null)) {
      const unit = this.transloco.translate(`portal.catalogue.ageUnit.${c.age.unit}`);
      const from = c.age.from ?? '';
      const to = c.age.to ?? '';
      parts.push(`${from}–${to} ${unit}`);
    }
    if (c.pregnant) parts.push(this.transloco.translate('portal.catalogue.profiles.pregnant'));
    if (c.trimester != null) {
      parts.push(
        this.transloco.translate('portal.catalogue.profiles.trimesterN', { n: c.trimester }),
      );
    }
    if (c.menopausalStatus) {
      parts.push(this.transloco.translate(`portal.catalogue.menopausal.${c.menopausalStatus}`));
    }
    if (c.cyclePhase) {
      parts.push(this.transloco.translate(`portal.catalogue.cyclePhase.${c.cyclePhase}`));
    }
    return parts;
  }

  /**
   * Soft delete.
   *
   * Refused server-side while any template reference still points at it: those
   * intervals would lose what they resolve against, and a result flagged by a
   * dangling profile is worse than no profile at all.
   */
  protected remove(row: TemplateProfileRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.catalogue.profiles.deleteTitle',
        messageKey: 'portal.catalogue.profiles.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.catalogue.profiles.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
