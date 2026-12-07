import {
  isProblemWhere,
  isScriptFile,
  PROBLEM_DETAIL_MAX,
  PROBLEM_REPORTS_PER_DAY,
  scrubProblemText,
  withoutKnown,
  type BrowserProblem,
  type ClientMessage,
  type GameId,
} from '@tank/shared';

/**
 * The page's own problem reports, for the problem feed (the server's problems.ts): the page hit an
 * error, couldn't reach the site, kept reconnecting, a game wouldn't load, the mic was blocked or
 * missing. Each says what went wrong and maybe which game, plus an error's words cleaned of
 * anything personal (scrubProblemText, and your own name); the server adds phone/tablet/computer,
 * the browser and its version. Never a name, chat text, a device number or an internet address.
 *
 * A browser sends PROBLEM_REPORTS_PER_DAY at most in a day (it keeps the times it sent them, here,
 * and the server counts too). A report made with no connection (couldn't reach the site) waits
 * here, at most WAITING_MAX for at most a day, and goes once the page is at a table. Automated
 * tests send none. The privacy page says all this.
 */

type Report = Omit<Extract<ClientMessage, { t: 'problem' }>, 't'>;

/** When this browser sent its reports (the last day's). */
const SENT_KEY = 'gd.problems';
/** Reports waiting for a connection. */
const WAITING_KEY = 'gd.problemsWaiting';
const WAITING_MAX = 3;
const DAY_MS = 86_400_000;

/** The parts of the page it uses (tests give their own). */
export interface ReporterEnv {
  now(): number;
  load(key: string): string | null;
  save(key: string, value: string | null): void;
  /** A program (the deploy's smoke tests, the browser tests), not a person. */
  automated(): boolean;
  /** Your own name, taken out of an error's words. */
  ownName(): string | null;
}

const browserEnv: ReporterEnv = {
  now: () => Date.now(),
  load: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  save: (key, value) => {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      /* storage off: this page's own count still holds */
    }
  },
  automated: () => {
    try {
      return navigator.webdriver === true;
    } catch {
      return false;
    }
  },
  ownName: () => {
    try {
      return localStorage.getItem('tank.name');
    } catch {
      return null;
    }
  },
};

export class ProblemReporter {
  private send: ((msg: ClientMessage) => void) | null = null;
  private owner: object | null = null;
  /** Already reported from this page (the same thing again isn't news). */
  private said = new Set<string>();
  /** This page's sends, for when storage is off. */
  private sentHere: number[] = [];

  /** (Made as the page loads: the page's one reporter, `problems`.) */
  constructor(private env: ReporterEnv = browserEnv) {
    this.tidy();
  }

  /**
   * Let go of what's older than a day: the times of reports sent before then, and reports that
   * have waited that long. Otherwise they'd stay until the browser's next report, or its next time
   * at a table, and the privacy page says "in the last day".
   */
  private tidy() {
    try {
      const since = this.env.now() - DAY_MS;
      const keep = (key: string, list: unknown[]) => {
        const was = this.env.load(key);
        const next = list.length ? JSON.stringify(list) : null;
        if (was !== null && was !== next) this.env.save(key, next);
      };
      keep(SENT_KEY, this.list(SENT_KEY).filter((t) => typeof t === 'number' && t > since));
      keep(WAITING_KEY, this.waiting());
    } catch {
      /* as below */
    }
  }

  private list(key: string): unknown[] {
    try {
      const v = JSON.parse(this.env.load(key) ?? '[]');
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }

  /** Times sent in the last day (here and in other tabs). */
  private sentToday(): number[] {
    const since = this.env.now() - DAY_MS;
    const stored = this.list(SENT_KEY).filter((t): t is number => typeof t === 'number' && t > since);
    const here = this.sentHere.filter((t) => t > since);
    return stored.length >= here.length ? stored : here;
  }

  private waiting(): { at: number; r: Report }[] {
    const since = this.env.now() - DAY_MS;
    return this.list(WAITING_KEY).filter((w): w is { at: number; r: Report } => {
      const x = w as { at?: unknown; r?: unknown } | null;
      return !!x && typeof x.at === 'number' && x.at > since && typeof x.r === 'object' && x.r !== null;
    });
  }

  /** Something went wrong. Sent now if the page is at a table, otherwise kept until it is. */
  report(what: BrowserProblem, o: { game?: GameId | null; detail?: unknown; where?: string | null; n?: number } = {}) {
    try {
      if (this.env.automated()) return;
      const r: Report = { what };
      if (o.game) r.game = o.game;
      if (o.detail !== undefined && o.detail !== null) {
        const name = this.env.ownName();
        const detail = scrubProblemText(withoutKnown(String(o.detail), name ? [name] : []), PROBLEM_DETAIL_MAX);
        if (detail) r.detail = detail;
      }
      if (o.where && isProblemWhere(o.where)) r.where = o.where;
      if (o.n !== undefined && Number.isInteger(o.n) && o.n >= 1 && o.n <= 1000) r.n = o.n;
      const key = `${r.what}|${r.game ?? ''}|${r.detail ?? ''}`;
      if (this.said.has(key)) return;
      // Counted when made, sent or waiting: a browser makes only so many in a day.
      const sent = this.sentToday();
      if (sent.length >= PROBLEM_REPORTS_PER_DAY) return;
      this.said.add(key);
      const now = this.env.now();
      this.sentHere = [...this.sentHere.filter((t) => t > now - DAY_MS), now];
      this.env.save(SENT_KEY, JSON.stringify([...sent, now]));
      if (this.send) this.send({ t: 'problem', ...r });
      else {
        const waiting = [...this.waiting(), { at: now, r }].slice(-WAITING_MAX);
        this.env.save(WAITING_KEY, JSON.stringify(waiting));
      }
    } catch {
      /* reporting a problem must never be one */
    }
  }

  /** The page is at a table: reports go now, and any waiting go too. `owner`: whose connection it is. */
  connected(send: (msg: ClientMessage) => void, owner?: object) {
    this.send = send;
    this.owner = owner ?? null;
    try {
      const waiting = this.waiting();
      this.env.save(WAITING_KEY, null);
      for (const w of waiting) send({ t: 'problem', ...w.r });
    } catch {
      /* as above */
    }
  }

  /** Not at a table now (or not connected): reports wait. (An old connection's going doesn't stop a newer one's.) */
  disconnected(owner?: object) {
    if (owner && this.owner && owner !== this.owner) return;
    this.send = null;
    this.owner = null;
  }
}

/** The page's one reporter. */
export const problems = new ProblemReporter();

/**
 * Where in our own scripts an error was: the file's name and line ("index-abc123.js:1:2345"), from
 * the error's own place or the first of our own lines in its stack. Never a folder or an address:
 * only a script's own file (isScriptFile), so not an inline script, whose place is the page's
 * address (a table's code, at a table) and which may be a browser add-on's.
 */
export function whereOf(origin: string, filename: unknown, line: unknown, col: unknown, stack: unknown): string | null {
  const name = (url: string) => /\/([A-Za-z0-9_.-]{1,80})(?:\?[^/]*)?$/.exec(url)?.[1] ?? null;
  if (typeof filename === 'string' && filename.startsWith(origin + '/') && typeof line === 'number' && line > 0) {
    const file = name(filename);
    if (isScriptFile(file)) return `${file}:${line}${typeof col === 'number' && col > 0 ? `:${col}` : ''}`;
  }
  if (typeof stack === 'string') {
    for (const l of stack.split('\n')) {
      const i = l.indexOf(origin + '/');
      if (i < 0) continue;
      const m = /\/([A-Za-z0-9_.-]{1,80})(?:\?[^:/]*)?:(\d{1,7}):(\d{1,7})/.exec(l.slice(i + origin.length));
      if (m && isScriptFile(m[1])) return `${m[1]}:${m[2]}:${m[3]}`;
    }
  }
  return null;
}

/**
 * Report errors in our own scripts (not other sites', nor browser add-ons'), and promises that
 * failed with nobody handling them. Once per kind of error per page.
 */
export function watchPageErrors(reporter: ProblemReporter = problems) {
  const origin = location.origin;
  window.addEventListener('error', (e) => {
    try {
      // A picture or sound that didn't load also arrives here (with no error): not ours to report.
      if (!(e instanceof ErrorEvent)) return;
      const where = whereOf(origin, e.filename, e.lineno, e.colno, (e.error as { stack?: unknown } | null)?.stack);
      if (!where) return;
      reporter.report('page-error', { detail: e.message, where });
    } catch {
      /* never */
    }
  });
  window.addEventListener('unhandledrejection', (e) => {
    try {
      const err = e.reason as { message?: unknown; stack?: unknown; name?: unknown } | null;
      const where = whereOf(origin, null, null, null, err?.stack);
      // Only our own (somewhere in our scripts): a browser add-on's aren't ours to report.
      if (!where) return;
      const text = typeof err?.message === 'string' ? `${typeof err.name === 'string' ? `${err.name}: ` : ''}${err.message}` : String(e.reason);
      reporter.report('page-error', { detail: text, where });
    } catch {
      /* never */
    }
  }, true);
}
