import { Injectable, inject } from '@angular/core';
import { map, Observable } from 'rxjs';

import { ListQuery } from '@space/core-http';
import { ApiService } from '../../../core/services/api.service';
import { ErpResource } from '../../../core/services/erp-resource';
import { ObjectId } from '../../../core/models/erp.models';
import {
  CompleteInspectionPayload,
  QualityCertificate,
  QualityInspectionEnums,
  QualityInspectionPayload,
  QualityInspectionRow,
  QualitySetting,
} from './quality.models';

/**
 * Quality inspections — `apps/erp/src/modules/quality/quality-inspections`.
 *
 * `complete` is guarded by `:approve`, not `:update`: keying readings at a bench
 * and signing off the decision they imply are two acts, and a release on
 * concession is precisely the one somebody is later asked to justify.
 */
@Injectable({ providedIn: 'root' })
export class QualityInspectionsApi extends ErpResource<
  QualityInspectionRow,
  QualityInspectionPayload
> {
  static readonly PATH = 'quality-inspections';
  readonly path = QualityInspectionsApi.PATH;

  enums(): Observable<QualityInspectionEnums> {
    return this.api.get<QualityInspectionEnums>(`${this.path}/enums`);
  }

  /**
   * A lot's whole history, each inspection judged. Newest first.
   *
   * Both inspections stay: "passed Tuesday, failed Thursday" is the sequence a
   * customer complaint is investigated with.
   */
  forLot(lotId: ObjectId): Observable<QualityInspectionRow[]> {
    return this.api.get<QualityInspectionRow[]>(`${this.path}/for-lot/${lotId}`);
  }

  /**
   * The decision standing for a lot, with the readings behind it.
   *
   * `null` when the laboratory has not decided — a real answer, and a different
   * one from "rejected".
   */
  certificate(lotId: ObjectId): Observable<QualityCertificate | null> {
    return this.api.get<QualityCertificate | null>(
      `${this.path}/certificate/${lotId}`,
    );
  }

  /** Pass and fail per item, counted by DECISION rather than by the readings. */
  summary(range: { from?: string; to?: string } = {}): Observable<unknown[]> {
    const query = new URLSearchParams();
    if (range.from) query.set('from', range.from);
    if (range.to) query.set('to', range.to);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return this.api.get<unknown[]>(`${this.path}/summary${suffix}`);
  }

  /** Signs it off, and applies the decision to the lot. */
  complete(
    id: ObjectId,
    payload: CompleteInspectionPayload,
  ): Observable<QualityInspectionRow> {
    return this.api.post<QualityInspectionRow>(
      `${this.path}/${id}/complete`,
      payload,
    );
  }
}

/**
 * The restore queue's shape: the shared screen renders `code` + `name`, and an
 * inspection has neither a name nor anything but its item to be known by.
 *
 * The journal's adapter, again — one field mapped for one consumer rather than
 * bending the row type every other screen reads.
 */
@Injectable({ providedIn: 'root' })
export class QualityInspectionsDeletedApi extends QualityInspectionsApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          name: (row as any).item?.name ?? row.code,
        })),
      })),
    );
  }
}

/**
 * The factory's quality policy — one row, read and edited.
 *
 * Not an `ErpResource`: there is no collection, no create and no id. The same
 * shape as the accounting settings, and the flag that matters is the shipping
 * gate.
 */
@Injectable({ providedIn: 'root' })
export class QualitySettingsApi {
  static readonly PATH = 'quality-settings';

  private readonly api = inject(ApiService);
  private readonly path = QualitySettingsApi.PATH;

  current(): Observable<QualitySetting> {
    return this.api.get<QualitySetting>(this.path);
  }

  /** Only what is sent is written — an omitted flag keeps its value. */
  save(patch: Partial<QualitySetting>): Observable<QualitySetting> {
    return this.api.patch<QualitySetting>(this.path, patch);
  }
}
