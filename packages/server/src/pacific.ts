/**
 * The site's days run midnight to midnight Pacific time (America/Los_Angeles; the user,
 * 2026-12-06), daylight saving included: a day is 23 hours long in March and 25 in November. The
 * logs are still one file per UTC day (eventlog.ts), so a Pacific day spans two of them.
 */

const ZONE = 'America/Los_Angeles';
const FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const pad = (n: number) => String(n).padStart(2, '0');

/** The wall clock in Los Angeles at `ms`. */
function wall(ms: number) {
  const p: Record<string, number> = {};
  for (const part of FORMAT.formatToParts(ms)) if (part.type !== 'literal') p[part.type] = Number(part.value);
  // (Some engines say 24 for midnight.)
  return { y: p.year, m: p.month, d: p.day, h: p.hour % 24, min: p.minute };
}

/** How far Pacific time is from UTC at `ms`, in ms (minus 8 or minus 7 hours). */
function offsetAt(ms: number) {
  const w = wall(ms);
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.min) - Math.floor(ms / 60_000) * 60_000;
}

/** The Pacific day `ms` falls on, as YYYY-MM-DD. */
export function pacificDay(ms: number): string {
  const w = wall(ms);
  return `${w.y}-${pad(w.m)}-${pad(w.d)}`;
}

/** When the clocks in Los Angeles say `hour`:00 on `day` (the hours that exist on every day). */
export function pacificTime(day: string, hour: number): number {
  const [y, m, d] = day.split('-').map(Number);
  const asUtc = Date.UTC(y, m - 1, d, hour);
  // Twice: the first guess's offset may be the other side of a clock change.
  let t = asUtc - offsetAt(asUtc);
  t = asUtc - offsetAt(t);
  return t;
}

/** The moment `day` starts (midnight Pacific). */
export const pacificMidnight = (day: string) => pacificTime(day, 0);

/** Noon Pacific on `day`: where a once-a-day number is stamped, so any day-long period holds one. */
export const pacificNoon = (day: string) => new Date(pacificTime(day, 12));

/** The day after (or `n` days after) a YYYY-MM-DD day. */
export function addDays(day: string, n = 1): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** The UTC days whose log files hold some of these Pacific days: each one, and the day after the last. */
export function utcFilesFor(days: readonly string[]): string[] {
  if (!days.length) return [];
  return [...days, addDays(days.at(-1)!)];
}

/**
 * The Pacific day of a log line's time (`at`, an ISO string). Pacific time is a whole number of
 * hours from UTC, so the answer only depends on the UTC hour: worked out once per hour.
 */
export function pacificDayOfLine(): (at: unknown) => string {
  const byHour = new Map<string, string>();
  return (at) => {
    if (typeof at !== 'string' || at.length < 13) return '';
    const hour = at.slice(0, 13);
    let day = byHour.get(hour);
    if (day === undefined) {
      const ms = Date.parse(`${hour}:00:00Z`);
      day = Number.isFinite(ms) ? pacificDay(ms) : '';
      byHour.set(hour, day);
    }
    return day;
  };
}
