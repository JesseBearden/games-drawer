import { slotOfCode, type Slot } from '@tank/shared';

/** The site gets this long to answer before we decide it can't be reached. */
const ANSWER_WAIT_MS = 5000;

/**
 * Reload for an update, but only once the site has answered. "Online" only means Wi-Fi: reloading
 * with no internet behind it leaves the browser's error page, and from the home screen icon there
 * is no way back from that. `wanted` is asked again after the wait (they may have moved on).
 */
export async function reloadIfSiteAnswers(wanted: () => boolean): Promise<boolean> {
  try {
    const noAnswer = new Promise<null>((done) => setTimeout(() => done(null), ANSWER_WAIT_MS));
    const res = await Promise.race([fetch('/healthz', { cache: 'no-store' }), noAnswer]);
    if (!res?.ok) return false;
  } catch {
    return false;
  }
  return wanted() && reloadForUpdate();
}

/**
 * This page is from before an update (the server says so, or a piece of it is gone). A page opened
 * from the home screen has no reload button, so reload it ourselves (it comes back to the same
 * table), once: if that didn't help, the caller says so instead.
 */
export function reloadForUpdate(): boolean {
  const KEY = 'gd.reloadedForUpdate';
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  location.reload();
  return true;
}

/** What this page's address asked for as it loaded: noted now, as main.ts (showRoute) tidies it right after. */
const LOADED_WITH = (() => {
  try {
    return location.search;
  } catch {
    return '';
  }
})();

/**
 * This page's address, asked for from the box a table is on; null if the page came from there and
 * going again can't help. `?page=` is only for the web server (deploy/fleetMap.ts): an old page
 * opened with `?slot=` would open its next tables there too (net.ts PAGE_SLOT), where a box that's
 * finishing up says no every time. A box from before 2026-12-28 doesn't know `?page=`, and it's the
 * front door for part of the first update after that: refused once more, the page tries `?slot=`,
 * which every box knows. The address alone says what's been tried, so it can't go round and round
 * (even with storage off), and any number of reloads each get back.
 */
export function boxPage(slot: Slot, path: string, search: string, loadedWith: string): string | null {
  const tried = new URLSearchParams(loadedWith);
  if (tried.get('slot') === slot) return null;
  const q = new URLSearchParams(search);
  q.delete('page');
  q.delete('slot');
  q.set(tried.get('page') === slot ? 'slot' : 'page', slot);
  return `${path}?${q}`;
}

/**
 * This page is from after an update, and the table is still going on the box from before it, which
 * can't talk to it. Load it again from that box, which has the page its tables talk to (Claude's
 * call, 2026-12-28: a page always came from the newest box, so a reload lost your table). The same
 * step of the browser's history, so Back is as it was. False if that has been tried.
 */
export function loadFromBox(code: string): boolean {
  const to = boxPage(slotOfCode(code), location.pathname, location.search, LOADED_WITH);
  if (!to) return false;
  history.replaceState(history.state, '', to);
  location.reload();
  return true;
}
