import { HttpContextToken } from '@angular/common/http';

/**
 * "A form is mounted and will render this request's 422 against its fields."
 *
 * Only `FormStore` can show a validation error where it belongs — on the
 * control that caused it — so a form submit deliberately gets NO toast: the red
 * borders say it better, and saying both says it twice.
 *
 * Everything else the app POSTs is a ROW ACTION: post a run, reverse a
 * movement, pay an invoice. There is no form behind those and no field to hang
 * a message on, so their 422 has nowhere to go — and the ERP answers every
 * business-rule refusal with a 422 (`runNothingRecorded`, `runNotDraft`,
 * `productionOrderNotRunnable`, every `runMeasurement*`). Silenced, the user
 * clicks Post, confirms, and the screen does nothing at all.
 *
 * So the marker is on the FORM path rather than the action path: a new endpoint
 * that forgets it reports too much, which somebody notices, instead of too
 * little, which nobody does.
 *
 * @see error.interceptor.ts — the one place this is read.
 */
export const FORM_SUBMIT = new HttpContextToken<boolean>(() => false);
