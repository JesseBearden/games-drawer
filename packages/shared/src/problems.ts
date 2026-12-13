/**
 * The problem feed (packages/server/src/problems.ts): one line per thing that went wrong, for the
 * people who run the site. A browser reports its own problems in a `problem` message (protocol.ts);
 * these are the kinds it may report, how many it may send, and how its words are made safe to send.
 * A line never holds a name, chat text, a device number or an internet address (the privacy page
 * says so).
 */

/** What a browser can say went wrong. */
export const BROWSER_PROBLEMS = [
  /** The page itself hit an error. */
  'page-error',
  /** It couldn't reach the server at all ("Couldn't reach Games Drawer"). */
  'connect-failed',
  /** It lost the table and took several tries to get back. */
  'reconnecting',
  /** A game's screen wouldn't download. */
  'game-load',
  /** The mic was blocked, or there was none. */
  'mic-blocked',
  'mic-missing',
  /** Voice stopped working partway through a call, and which part went quiet; and that it came back (client voiceWatch.ts). */
  'voice-stuck',
  'voice-back',
] as const;
export type BrowserProblem = (typeof BROWSER_PROBLEMS)[number];
export const isBrowserProblem = (v: unknown): v is BrowserProblem => (BROWSER_PROBLEMS as readonly unknown[]).includes(v);

/**
 * Problem reports one browser sends in a day, at most: counted by the browser itself, and again by
 * the server (per device and per connection). The privacy page says each browser sends only a few.
 */
export const PROBLEM_REPORTS_PER_DAY = 10;

/** The most of an error's words a line keeps. */
export const PROBLEM_DETAIL_MAX = 160;

/**
 * One of our scripts' file names ("index-abc123.js"). Not any other address on our site: an
 * inline script's place is the page's own address, a table's among them ("/r/BCDFGH"), and the
 * scripts browser add-ons put into the page are inline.
 */
export const isScriptFile = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.-]{1,80}$/.test(v) && /\.m?js$/.test(v);

/** Where in our own scripts an error happened: a script's file name and its line (and column). */
export const isProblemWhere = (v: unknown): v is string => {
  const m = typeof v === 'string' ? /^([^:]*):\d{1,7}(:\d{1,7})?$/.exec(v) : null;
  return !!m && isScriptFile(m[1]);
};

/**
 * An error's words made safe to send. Anything in quotes goes: that's where an error repeats what
 * it was given (a message, a name, the text it couldn't read). So do web, email and internet
 * addresses, table codes, and long numbers and codes of any kind (a device number among them).
 * What's left is cut short. (No lookbehind in these patterns: iPhones before iOS 16.4 can't load a
 * page that has one.)
 */
export function scrubProblemText(text: string, max = PROBLEM_DETAIL_MAX): string {
  let s = String(text)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    // Quoted: "…", `…` and “…” always; '…' and ‘…’ only where a word doesn't run into them (can't).
    .replace(/"[^"]*"|`[^`]*`|“[^”]*”/g, '…')
    .replace(/(^|[^A-Za-z0-9])'[^']*'/g, '$1…')
    .replace(/(^|[^A-Za-z0-9])‘[^’]*’/g, '$1…');
  // A quote left open (the words were cut short): everything after it goes too.
  s = s.replace(/["`“][\s\S]*$/, '…');
  s = s
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S*/gi, '…')
    .replace(/\b(?:blob|data|about|javascript|mailto):\S*/gi, '…')
    .replace(/\S+@\S+/g, '…')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '…')
    .replace(/\b(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}\b/gi, '…')
    .replace(/\b[BCDFGHJKLMNPQRSTVWXZ]{6}\b/g, '…')
    .replace(/\b[0-9a-f]{8,}\b/gi, '…')
    .replace(/\b(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{12,}\b/g, '…')
    .replace(/\d{5,}/g, '…')
    .replace(/(?:…\s*){2,}/g, '… ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/**
 * Take out any of `known` (the names of the people at the table, what was said there, your own
 * name) that an error's words happen to hold: whole words only, whatever their capitals.
 */
export function withoutKnown(text: string, known: readonly string[]): string {
  let s = text;
  for (const k of known) {
    const word = k.trim();
    if (word.length < 2) continue;
    const esc = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${esc}(?=$|[^\\p{L}\\p{N}])`, 'giu'), '$1…');
  }
  return s;
}
