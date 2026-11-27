import { HttpContext, HttpContextToken } from '@angular/common/http';

/**
 * Marks a request made by the PATIENT pages (`/patient`, `/r/:token`) — never
 * by the laboratory's staff.
 *
 * Two interceptors read it:
 *
 * - `authTokenInterceptor` leaves the request alone: no staff token on it (a
 *   receptionist's session open in the same browser must not ride along on a
 *   patient's request), and no refresh-and-retry on a 401 (the patient's token
 *   is not refreshed — the patient signs in again).
 * - `errorInterceptor` still turns the answer into a typed `ApiError`, but
 *   shows no toast: the patient pages say what went wrong beside the field
 *   that caused it, and a toast as well would say it twice.
 */
export const PATIENT_CALL = new HttpContextToken<boolean>(() => false);

export function patientCall(): HttpContext {
  return new HttpContext().set(PATIENT_CALL, true);
}
