import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EMPTY_TABLE_MS, gameInfo, GAMES, isSolVariant, packSolGame, PROBLEM_REPORTS_PER_DAY, SOL_KEEP_LEFT_MS, solNewGame, solShownOf } from '@tank/shared';
import { LOG_KEEP_DAYS } from '../src/eventlog';
import { minuteMetrics } from '../src/metrics';
import { ProblemFeed } from '../src/problems';
import { PUZZLE_KEEP_DAYS } from '../src/puzzleStore';
import { RECENT_MESSAGES } from '../src/room';
import { CHAT_HISTORY_SIZE, DEFAULT_ICE_SERVERS, stunFromTurn } from '../src/server';
import { securityHeaders } from '../src/static';

/**
 * The privacy page and house rules (in index.html) make promises the code has to keep. If one of
 * these fails, change the page in the same commit as the code, and update its date (DESIGN.md).
 */
const html = fs.readFileSync(new URL('../../client/index.html', import.meta.url), 'utf8');
const page = (id: string) => {
  const m = new RegExp(`<section id="${id}"[\\s\\S]*?</section>`).exec(html);
  if (!m) throw new Error(`no #${id} in index.html`);
  return m[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
};
const privacy = page('page-privacy');
const rules = page('page-rules');

describe('the privacy page and house rules match the code', () => {
  it('says how long logs, reported messages and saved puzzles are kept', () => {
    expect(privacy).toContain(`Logs are deleted after ${LOG_KEEP_DAYS} days`);
    expect(privacy).toContain(`It’s deleted after ${LOG_KEEP_DAYS} days`); // a reported message lives in the chat log
    expect(privacy).toContain(`deleted after ${LOG_KEEP_DAYS} days too`); // the boxes' own logs (deploy/setup.sh)
    expect(rules).toContain(`kept for ${LOG_KEEP_DAYS} days`);
    expect(privacy).toContain(`nobody has played for ${PUZZLE_KEEP_DAYS} days is deleted`);
  });

  it('says how many messages a table keeps', () => {
    expect(privacy).toContain(`keeps the last ${CHAT_HISTORY_SIZE} while the table is open`);
    expect(privacy).toContain(`up to ${RECENT_MESSAGES} recent ones so a message that gets reported can be found`);
    expect(privacy).toContain('All of them are erased when the table closes');
  });

  it('says how long after everyone has left a table closes', () => {
    const solitaires = (['klondike', 'spider', 'freecell'] as const).map((g) => gameInfo(g).name).join(', ');
    expect(privacy).toContain(`about ${EMPTY_TABLE_MS / 60_000} minutes after everyone has left it, or ${SOL_KEEP_LEFT_MS / 60_000} for ${solitaires} and ${gameInfo('pyramid').name}`);
  });

  it('says the browser remembers the last table you were at (rejoin.ts)', () => {
    expect(privacy).toContain('the code of the last table you were at and which game it was playing, so the home page can offer to take you back (forgotten when you leave the table or it has closed)');
  });

  it('says your solitaire games are saved in the browser, which ones, and for how long (solSaved.ts)', () => {
    const [last, ...rest] = GAMES.filter((g) => isSolVariant(g.id)).map((g) => g.name).reverse();
    expect(privacy).toContain(`your unfinished games of ${rest.reverse().join(', ')} and ${last}, one of each, so you can carry on later (the cards, your moves, how many hints you’ve had and the rules you picked; each is there until you win it or deal again, with no time limit)`);
    // Everything that's saved is something the page names.
    const g = solNewGame('klondike', 4, { draw: 3, trips: 0, undo: true, hint: true }, { seed: 1, swap: 0, id: 1, back: 1, n: 1 });
    expect(Object.keys(JSON.parse(packSolGame(g, 1)) as object).sort()).toEqual(['at', 'back', 'board', 'draw', 'game', 'hint', 'hinted', 'id', 'moves', 'n', 'past', 'suits', 'trips', 'undo', 'v']);
    // And the table is only shown how it looks: face-down cards are counted, never named.
    expect(privacy).toContain('Face-down cards are never sent');
    const down = [...g.board.stock, ...g.board.tableau.flatMap((c) => c.down)];
    expect(down.filter((c) => JSON.stringify(solShownOf(g)).includes(c))).toEqual([]);
  });

  it('says a table remembers where it was started from, scrambled', () => {
    expect(privacy).toContain('remembers, scrambled the same way, the address it was started from until it closes');
  });

  it('only involves our own servers: no outside fonts, and voice set-up through our relay', () => {
    expect(privacy).toContain('Only Amazon Web Services');
    // Nothing on the page itself loads from anywhere else.
    expect(html).not.toMatch(/googleapis|gstatic|<script[^>]+src="https?:/);
    const csp = securityHeaders('gamesdrawer.com')['content-security-policy'];
    expect(csp).toContain("font-src 'self'");
    expect(csp).not.toContain('google');
    // With the relay set up (the hosted site), STUN is ours; Google's is only the no-relay fallback.
    expect(JSON.stringify(stunFromTurn(['turn:203.0.113.7:3478?transport=udp']))).not.toContain('google');
    expect(JSON.stringify(DEFAULT_ICE_SERVERS)).toContain('google');
  });

  it('says what happens to your own photos: checked by Rekognition, never saved, gone with the table', () => {
    expect(privacy).toContain('checked automatically for nudity, violence and the like by Amazon Rekognition');
    expect(privacy).toContain('kept only in our server’s memory, never saved, and it’s deleted when the table closes');
    expect(privacy).toContain('location, date and camera details behind on your device');
    expect(privacy).toContain('A finished puzzle is deleted');
    expect(rules).toContain('Only add photos you’re allowed to share');
    // Reading the chosen photo on the device (blob:) is the one extra the page needs.
    expect(securityHeaders('gamesdrawer.com')['content-security-policy']).toContain("img-src 'self' data: blob:");
  });

  it('says what the counts are: by device, Pacific days, kinds and tables, each server’s health, and nothing about anyone', () => {
    expect(privacy).toContain('counts how many devices are at a table, in each game, on a phone, tablet or computer, in voice and going through our voice relay, and how many tables have someone at them');
    expect(privacy).toContain('how many different devices were at a table that day (days run midnight to midnight Pacific time)');
    expect(privacy).toContain('No names, internet addresses or device numbers go with them');
    expect(privacy).toContain('keeps them for up to 15 months');
    expect(privacy).toContain('keeps the day’s scrambled device numbers (the same ones in the logs) in its memory until the end of the day');
    // Every number a minute sends is one the page names.
    const said: Record<string, string> = {
      People: 'how many devices are at a table',
      InVoice: 'in voice',
      OnRelay: 'going through our voice relay',
      Tables: 'how many tables have someone at them',
      DevicesPerDay: 'how many different devices were at a table that day',
      CPU: 'how hard it’s working',
      Lag: 'how quickly it answers',
      Memory: 'how full its memory and disk are',
      // The game server's own share of its memory limit: still how full its memory is, about the server, not anyone.
      ServerMemory: 'how full its memory and disk are',
      Disk: 'how full its memory and disk are',
      Connections: 'how many connections and voice relay places it has in use',
      RelaySlots: 'how many connections and voice relay places it has in use',
      DataOut: 'how much it has sent',
    };
    const metricsSrc = fs.readFileSync(new URL('../src/metrics.ts', import.meta.url), 'utf8') + fs.readFileSync(new URL('../src/health.ts', import.meta.url), 'utf8');
    const sent = new Set([...metricsSrc.matchAll(/name: '([A-Za-z]+)'|add\('([A-Za-z]+)'/g)].map((m) => m[1] ?? m[2]));
    expect([...sent].sort()).toEqual(Object.keys(said).sort());
    for (const words of Object.values(said)) expect(privacy).toContain(words);
    // The People counts' only labels: the game and the kind of device.
    expect(minuteMetrics([{ key: 'd', table: 'BCDFGH', game: 'hearts', kind: 'tablet', inVoice: true, relayed: true }]).flatMap((d) => Object.keys(d.dims ?? {}))).toEqual(['Game', 'Kind']);
  });

  it('says what a problem report holds, and never holds', async () => {
    expect(privacy).toContain('A note says what went wrong, in which game, whether it was on a phone, tablet or computer, the browser and its version, and which version of the site it was');
    expect(privacy).toContain('It never includes a name, what anyone said in chat, a device number or an internet address');
    expect(privacy).toContain(`Each browser sends at most ${PROBLEM_REPORTS_PER_DAY} a day`);
    // The server's own notes about a connection (a dropped one, voice that failed, a full table).
    expect(privacy).toContain('The server adds a few of its own, like a dropped connection, under the same rules');
    expect(privacy).toContain('they’re deleted after 30 days');
    expect(privacy).toContain('when it sent us any problem reports in the last day, with any still waiting to be sent');
    // The log group keeps them 30 days.
    const stack = fs.readFileSync(new URL('../../../infra/lib/stack.ts', import.meta.url), 'utf8');
    expect(stack).toMatch(/logGroupName: PROBLEM_LOG_GROUP, retention: logs\.RetentionDays\.ONE_MONTH/);
    // A line has only what the page says (and where in our own code an error was, and how many).
    const lines: string[] = [];
    const feed = new ProblemFeed({ sink: { put: async (l) => void lines.push(...l.map((x) => x.line)) }, live: () => true, release: 'abc', box: 'a' });
    const conn = { send() {}, close() {}, kind: 'phone' as const, browser: 'Safari 17.4', net: 'secret-net' };
    feed.browser({ t: 'problem', what: 'page-error', detail: 'Error at 203.0.113.9', where: 'x.js:1:2', n: 2 }, { conn, key: 'device-key', game: 'hearts', known: () => ['Mom'] });
    feed.server('dropped', { conn, game: 'hearts' });
    await feed.flush();
    feed.stop();
    const allowed = ['what', 'from', 'game', 'kind', 'browser', 'release', 'box', 'detail', 'where', 'n'];
    for (const l of lines) for (const k of Object.keys(JSON.parse(l))) expect(allowed).toContain(k);
    expect(lines.join('')).not.toMatch(/device-key|secret-net|203\.0\.113\.9/);
    // Its count by (scrambled) address is held in memory for the hour, as the Logs item says.
    expect(privacy).toContain('Your internet address is kept in our servers’ memory while you’re connected and for up to about an hour after, to stop abuse like too many tries');
    const clock = { now: Date.parse('2026-12-07T18:59:00Z') };
    const timed = new ProblemFeed({ sink: { put: async () => {} }, live: () => true, now: () => clock.now });
    timed.browser({ t: 'problem', what: 'mic-blocked' }, { conn, key: 'device-key', game: 'hearts' });
    const held = () => (timed as unknown as { perAddress: Map<string, number> }).perAddress;
    expect(held().has('secret-net')).toBe(true);
    clock.now += 60 * 60_000;
    await timed.flush();
    expect(held().size).toBe(0);
    timed.stop();
  });

  it('carries a date', () => {
    expect(privacy).toMatch(/Last updated [A-Z][a-z]+ \d{1,2}, \d{4}/);
    expect(rules).toMatch(/Last updated [A-Z][a-z]+ \d{1,2}, \d{4}/);
  });
});
