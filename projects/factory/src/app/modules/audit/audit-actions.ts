import { Color } from '@space/ui';

/**
 * How an action looks, in one place.
 *
 * The list and the detail modal both draw it, and an action that is red in one
 * and grey in the other is two answers to the same question. The mapping is by
 * PREFIX for the bulk actions, so `bulk_soft_delete` reads like `soft_delete`
 * rather than falling through to neutral — they are the same act, done to many
 * rows at once.
 */
export function actionColor(action: string): Color {
  if (action.includes('create')) return 'success';
  if (action.includes('restore')) return 'primary';
  if (action.includes('hard_delete')) return 'error';
  if (action.includes('delete')) return 'error';
  if (action.includes('deactivate')) return 'warning';
  if (action.includes('activate')) return 'success';
  if (action.includes('update')) return 'primary';
  if (action === 'login' || action === 'logout') return 'neutral';
  return 'neutral';
}

/** The icon beside it, from the shared sprite. */
export function actionIcon(action: string): string {
  if (action.includes('create')) return 'plus';
  if (action.includes('restore')) return 'reload';
  if (action.includes('delete')) return 'delete';
  if (action.includes('deactivate')) return 'circle-error';
  if (action.includes('activate')) return 'check-mark';
  if (action.includes('update')) return 'edit';
  if (action === 'login') return 'login';
  if (action === 'logout') return 'logout';
  return 'file';
}
