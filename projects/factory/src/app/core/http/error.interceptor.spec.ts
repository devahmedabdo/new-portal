import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Injectable, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ToastService } from '@space/ui';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ErpResource } from '../services/erp-resource';
import { ApiService } from '../services/api.service';
import { errorInterceptor } from './error.interceptor';

/**
 * THE regression: a row action that fails silently.
 *
 * The ERP answers every business-rule refusal with a 422 — posting a run with
 * nothing on the sheet (`runNothingRecorded`), posting one that is not a draft
 * (`runNotDraft`), a required reading left blank. The interceptor used to
 * silence 422 wholesale, on the reasoning that "the form renders those errors
 * against the offending fields" — true of a form submit, and false of the ten
 * screens whose Post and Reverse buttons are row actions with no form at all.
 *
 * The result was a button that did nothing: the confirm dialog closed, the
 * request was refused, and not one pixel changed. Nothing in the toolchain sees
 * this — the request is made, the types are right, and the failure is the
 * ABSENCE of a message, which no compiler and no type has an opinion about.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** A 422 exactly as the ERP's global exception filter shapes one. */
const REFUSAL = {
  success: false,
  message: 'المخرجات: لم يُسجَّل شيء على هذه التشغيلة',
  errors: { outputs: 'لم يُسجَّل شيء على هذه التشغيلة' },
};

/** A module client, shaped like every real one. */
@Injectable()
class RunsApi extends ErpResource<{ _id: string }> {
  readonly path = 'production-runs';

  /** Declared by the client itself, exactly as the real action endpoints are. */
  postRun(id: string) {
    return this.api.post(`${this.path}/${id}/post`, {});
  }
}

function setup() {
  const show = vi.fn();

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(withInterceptors([errorInterceptor])),
      provideHttpClientTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      { provide: ToastService, useValue: { show } },
      RunsApi,
    ],
  });

  return {
    show,
    runs: TestBed.inject(RunsApi),
    api: TestBed.inject(ApiService),
    http: TestBed.inject(HttpClient),
    backend: TestBed.inject(HttpTestingController),
  };
}

/** Answers the one pending request with the ERP's 422 envelope. */
function refuse(backend: HttpTestingController, status = 422): void {
  backend
    .expectOne(() => true)
    .flush(REFUSAL, { status, statusText: 'Unprocessable Entity' });
}

describe('a refused row action reaches the user', () => {
  it('toasts the 422 of a row action, which has no form to render it', () => {
    const { runs, backend, show } = setup();
    let caught: unknown = null;

    runs.postRun('r1').subscribe({ error: (error) => (caught = error) });
    refuse(backend);

    expect(show).toHaveBeenCalledTimes(1);
    // The ERP already translated it into the `x-lang` language — shown verbatim
    // rather than re-keyed through transloco.
    expect(show.mock.calls[0][0]).toMatchObject({ message: REFUSAL.message, type: 'error' });
    expect(caught).toBeTruthy();
  });

  /**
   * The other half of the contract, and the reason the silence existed. A form
   * puts these on the offending controls; a toast repeating them is noise.
   */
  it('stays quiet on a create, which renders the errors on its own fields', () => {
    const { runs, backend, show } = setup();
    let caught: unknown = null;

    runs.create({ _id: 'x' }).subscribe({ error: (error) => (caught = error) });
    refuse(backend);

    expect(show).not.toHaveBeenCalled();
    // Silenced, not swallowed — the form still receives it.
    expect(caught).toBeTruthy();
  });

  it('stays quiet on an update for the same reason', () => {
    const { runs, backend, show } = setup();

    runs.update('r1', {}).subscribe({ error: () => undefined });
    refuse(backend);

    expect(show).not.toHaveBeenCalled();
  });

  /**
   * `restore` and `remove` are on the base class but are ROW ACTIONS — no form
   * is mounted, so their refusal has to be spoken aloud like any other.
   */
  it('toasts a refused delete, which is a row action on the base class', () => {
    const { runs, backend, show } = setup();

    runs.remove('r1').subscribe({ error: () => undefined });
    refuse(backend);

    expect(show).toHaveBeenCalledTimes(1);
  });

  it('says nothing about a failed GET, which is the page own empty state', () => {
    const { runs, backend, show } = setup();

    runs.get('r1').subscribe({ error: () => undefined });
    refuse(backend);

    expect(show).not.toHaveBeenCalled();
  });

  it('reports a 400 on a row action exactly as it always did', () => {
    const { runs, backend, show } = setup();

    runs.postRun('r1').subscribe({ error: () => undefined });
    refuse(backend, 400);

    expect(show).toHaveBeenCalledTimes(1);
  });
});
