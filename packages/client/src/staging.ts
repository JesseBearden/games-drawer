import { isStagingHost } from '@tank/shared';

/**
 * Is this page the staging site, or on your own computer? Games offered on staging only
 * (`offered: 'staging'` in games.ts) show only there. The dev server counts too, on a phone
 * reaching it by the computer's network address as well.
 */
export function onStaging(): boolean {
  if (import.meta.env.DEV) return true;
  return typeof location !== 'undefined' && isStagingHost(location.hostname);
}
