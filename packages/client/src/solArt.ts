import { CARD_BACK_COUNT } from '@tank/shared';

/**
 * The solitaire games' pictures, kept with the game while the page is open (user, 2026-12-28: it
 * plays with no service). A browser only keeps a picture's file for ten minutes before it asks for
 * it again, which with no signal means a new deal with holes for its Queens; so each is fetched once
 * and held here, and shown from that. Until one has come, its own address is used, as anywhere.
 */
const kept = new Map<string, string>();
const coming = new Map<string, Promise<boolean>>();

/** Where to show a picture from. */
export const artUrl = (path: string) => kept.get(path) ?? path;

/** A card face's drawing, with its pictures shown from what's kept. */
export const withArt = (html: string) => html.replace(/\/art\/[\w/-]+\.webp/g, artUrl);

function fetchArt(path: string): Promise<boolean> {
  if (kept.has(path)) return Promise.resolve(true);
  let p = coming.get(path);
  if (!p) {
    p = fetch(path)
      .then(async (r) => {
        if (!r.ok) return false;
        kept.set(path, URL.createObjectURL(await r.blob()));
        return true;
      })
      .catch(() => false)
      .finally(() => coming.delete(path));
    coming.set(path, p);
  }
  return p;
}

/** Fetch these, a few at a time, and keep them. True once they're all here. */
export async function keepArt(paths: readonly string[]): Promise<boolean> {
  const left = paths.filter((p) => !kept.has(p));
  let all = true;
  const worker = async () => {
    for (let p = left.shift(); p; p = left.shift()) if (!(await fetchArt(p))) all = false;
  };
  await Promise.all([worker(), worker(), worker()]);
  return all;
}

const SUITS = ['S', 'H', 'D', 'C'];
/** Every picture on this face's cards (paperArt.ts: the phone face, or the usual one). */
export const faceArt = (phone: boolean): string[] => {
  const royals = SUITS.flatMap((s) => ['J', 'Q', 'K'].map((r) => `/art/cards/${phone ? 'phone/' : ''}${r}${s}.webp`));
  return phone ? [...SUITS.map((s) => `/art/cards/phone/suit-${s}.webp`), ...royals] : royals;
};

// ---- card backs

export const backArt = (n: number) => `/art/backs/back-${String(n).padStart(2, '0')}.webp`;
/** This many backs nobody has seen yet are kept for the next deals (all thirty are 800 KB). */
const SPARE_BACKS = 3;
const BACKS = Array.from({ length: CARD_BACK_COUNT }, (_, i) => i + 1);
/** Backs this page has dealt with. */
const seen = new Set<number>();
const pick = (list: readonly number[]) => list[Math.floor(Math.random() * list.length)];

/** A back for a new deal, other than the last one's: a new one that's kept, or any that's kept, or (with none yet) any. */
export function nextBack(last: number | null): number {
  const others = BACKS.filter((n) => n !== last);
  const here = others.filter((n) => kept.has(backArt(n)));
  const fresh = here.filter((n) => !seen.has(n));
  return pick(fresh.length ? fresh : here.length ? here : others);
}

/** Keep the back on the table, and a few new ones for the next deals. */
export function keepBacks(now: number): Promise<boolean> {
  seen.add(now);
  const unseen = BACKS.filter((n) => !seen.has(n));
  const more = unseen.filter((n) => !kept.has(backArt(n))).sort(() => Math.random() - 0.5);
  const ready = unseen.length - more.length;
  return keepArt([now, ...more.slice(0, Math.max(0, SPARE_BACKS - ready))].map(backArt));
}

// ---- felts

/** The felts a win's sheet and the notes at the foot are made of, which first show just when there may be no signal. */
const FELTS = ['paper', 'linen', 'white', 'cobalt'];
export async function keepFelts(el: HTMLElement) {
  await keepArt(FELTS.map((f) => `/art/felt/${f}.webp`));
  for (const f of FELTS) if (kept.has(`/art/felt/${f}.webp`)) el.style.setProperty(`--${f}-img`, `url('${artUrl(`/art/felt/${f}.webp`)}')`);
}
