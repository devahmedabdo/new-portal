/**
 * The navigation state that asks the visits list for TODAY — what the header's
 * "Today's visits" sends (`QuickAction.state`).
 *
 * In the navigation's state rather than the URL: a fresh open of `/visits`
 * already rests on today, and what this adds is the case the URL cannot say —
 * the list ALREADY open on another period, which the router reuses, so its
 * filters would otherwise stay where they were while the button said "today".
 *
 * A file of its own so the header, which is in the first load, does not pull
 * the visits page in with it.
 */
export const VISITS_TODAY_STATE = 'visitsToday';
