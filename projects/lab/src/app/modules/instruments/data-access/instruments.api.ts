import { Injectable } from '@angular/core';
import { ListQuery, Paginated } from '@space/core-http';
import { Observable } from 'rxjs';

import { LookupItem, ObjectId } from '../../../core/models/lis.models';
import { LisResource } from '../../../core/services/lis-resource';
import {
  ConnectorRow,
  ConnectorWithKey,
  InstrumentMapping,
  InstrumentMessageRow,
  InstrumentPayload,
  InstrumentPreset,
  InstrumentRow,
  MappingSuggestion,
  SeenCode,
} from './instruments.models';

/** The analysers — see `apps/lab/src/modules/instruments/FRONTEND.md`. */
@Injectable({ providedIn: 'root' })
export class InstrumentsApi extends LisResource<InstrumentRow, InstrumentPayload> {
  static readonly PATH = 'instruments';
  readonly path = InstrumentsApi.PATH;

  presets(): Observable<InstrumentPreset[]> {
    return this.api.get<InstrumentPreset[]>(`${this.path}/presets`);
  }

  /** What the preset says the analyser's codes are, matched to this lab's parameters — not saved. */
  suggestions(id: ObjectId): Observable<MappingSuggestion[]> {
    return this.api.get<MappingSuggestion[]>(`${this.path}/${id}/mapping-suggestions`);
  }

  /** The codes the analyser has actually sent, each with the parameter it most likely is. */
  seenCodes(id: ObjectId): Observable<SeenCode[]> {
    return this.api.get<SeenCode[]>(`${this.path}/${id}/seen-codes`);
  }

  /**
   * Names for the parameters a code table already points at. The picker's own
   * lookup is a 50-row window, and a blood-count table reaches past it.
   */
  parameterLabels(ids: ObjectId[]): Observable<LookupItem[]> {
    return this.api.get<LookupItem[]>(`lab-parameters/lookup?ids=${ids.join(',')}`);
  }

  /** The whole code table, sent whole. */
  setMappings(id: ObjectId, mappings: InstrumentMapping[]): Observable<InstrumentRow> {
    return this.api.patch<InstrumentRow>(`${this.path}/${id}/mappings`, { mappings });
  }
}

/** The connectors. A key is in the answer that creates it, and never again. */
@Injectable({ providedIn: 'root' })
export class InstrumentConnectorsApi extends LisResource<ConnectorRow, Partial<ConnectorRow>> {
  static readonly PATH = 'instrument-connectors';
  readonly path = InstrumentConnectorsApi.PATH;

  createWithKey(payload: { name: string; notes?: string | null }): Observable<ConnectorWithKey> {
    return this.api.post<ConnectorWithKey>(this.path, payload);
  }

  rotateKey(id: ObjectId): Observable<ConnectorWithKey> {
    return this.api.post<ConnectorWithKey>(`${this.path}/${id}/rotate-key`, {});
  }
}

/** What the analysers sent, and the inbox of what needs a person. */
@Injectable({ providedIn: 'root' })
export class InstrumentMessagesApi extends LisResource<InstrumentMessageRow> {
  static readonly PATH = 'instrument-messages';
  readonly path = InstrumentMessagesApi.PATH;

  inbox(query?: ListQuery): Observable<Paginated<InstrumentMessageRow>> {
    return this.api.list<InstrumentMessageRow>(`${this.path}?inbox=true`, query);
  }

  inboxCount(): Observable<{ count: number }> {
    return this.api.get<{ count: number }>(`${this.path}/inbox-count`);
  }

  assign(id: ObjectId, visitCode: string): Observable<InstrumentMessageRow> {
    return this.api.post<InstrumentMessageRow>(`${this.path}/${id}/assign`, { visitCode });
  }

  retry(id: ObjectId): Observable<InstrumentMessageRow> {
    return this.api.post<InstrumentMessageRow>(`${this.path}/${id}/retry`, {});
  }

  /** A value the analyser could not enter, typed from the message: the person's own result entry. */
  enter(id: ObjectId, code: string, value: string): Observable<InstrumentMessageRow> {
    return this.api.post<InstrumentMessageRow>(`${this.path}/${id}/enter`, { code, value });
  }

  dismiss(id: ObjectId): Observable<InstrumentMessageRow> {
    return this.api.post<InstrumentMessageRow>(`${this.path}/${id}/dismiss`, {});
  }
}
