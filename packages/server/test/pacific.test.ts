/** The site's days run midnight to midnight Pacific (pacific.ts), clock changes included. */
import { describe, expect, it } from 'vitest';
import { addDays, pacificDay, pacificDayOfLine, pacificMidnight, pacificNoon, pacificTime, utcFilesFor } from '../src/pacific';

const at = (iso: string) => Date.parse(iso);

describe('Pacific days', () => {
  it('a day starts at midnight in Los Angeles, not at midnight UTC', () => {
    expect(pacificDay(at('2026-12-07T07:59:59Z'))).toBe('2026-12-06');
    expect(pacificDay(at('2026-12-07T08:00:00Z'))).toBe('2026-12-07');
    expect(pacificDay(at('2026-07-04T06:59:59Z'))).toBe('2026-07-03'); // summer: 7 hours behind
    expect(pacificDay(at('2026-07-04T07:00:00Z'))).toBe('2026-07-04');
    expect(new Date(pacificMidnight('2026-12-07')).toISOString()).toBe('2026-12-07T08:00:00.000Z');
    expect(new Date(pacificMidnight('2026-07-04')).toISOString()).toBe('2026-07-04T07:00:00.000Z');
  });

  it('the day the clocks go forward (March 8, 2026) is 23 hours long', () => {
    const start = pacificMidnight('2026-03-08');
    const end = pacificMidnight('2026-03-09');
    expect(new Date(start).toISOString()).toBe('2026-03-08T08:00:00.000Z');
    expect(new Date(end).toISOString()).toBe('2026-03-09T07:00:00.000Z');
    expect((end - start) / 3_600_000).toBe(23);
    expect(pacificDay(end - 1)).toBe('2026-03-08');
    expect(pacificDay(end)).toBe('2026-03-09');
    // Noon is after the change: 19:00 UTC.
    expect(pacificNoon('2026-03-08').toISOString()).toBe('2026-03-08T19:00:00.000Z');
    expect(new Date(pacificTime('2026-03-08', 3)).toISOString()).toBe('2026-03-08T10:00:00.000Z');
  });

  it('the day the clocks go back (November 1, 2026) is 25 hours long', () => {
    const start = pacificMidnight('2026-11-01');
    const end = pacificMidnight('2026-11-02');
    expect(new Date(start).toISOString()).toBe('2026-11-01T07:00:00.000Z');
    expect(new Date(end).toISOString()).toBe('2026-11-02T08:00:00.000Z');
    expect((end - start) / 3_600_000).toBe(25);
    expect(pacificDay(end - 1)).toBe('2026-11-01');
    expect(pacificNoon('2026-11-01').toISOString()).toBe('2026-11-01T20:00:00.000Z');
  });

  it('a once-a-day number stamped at noon falls in exactly one day-long period of any start', () => {
    for (const day of ['2026-03-08', '2026-06-15', '2026-11-01', '2026-12-31']) {
      const noon = pacificNoon(day).getTime();
      expect(pacificDay(noon)).toBe(day);
      expect(noon - pacificMidnight(day)).toBeGreaterThanOrEqual(11 * 3_600_000);
    }
  });

  it('a day’s lines are in two UTC log files: its own date’s and the next', () => {
    expect(utcFilesFor(['2026-12-06'])).toEqual(['2026-12-06', '2026-12-07']);
    expect(utcFilesFor(['2026-12-30', '2026-12-31'])).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    expect(utcFilesFor([])).toEqual([]);
    expect(addDays('2026-02-28')).toBe('2026-03-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('sorts log lines by their Pacific day', () => {
    const dayOf = pacificDayOfLine();
    expect(dayOf('2026-12-07T07:30:00.000Z')).toBe('2026-12-06');
    expect(dayOf('2026-12-07T08:30:00.000Z')).toBe('2026-12-07');
    expect(dayOf('2026-11-02T07:30:00.000Z')).toBe('2026-11-01'); // the extra hour in November
    expect(dayOf(undefined)).toBe('');
    expect(dayOf('nonsense')).toBe('');
  });
});
