import fs from 'node:fs';
import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import { isPuzzleId, puzzleProgress, type PuzzleState, type PuzzleSummary } from '@tank/shared';

/** Saves nobody has played this long are deleted (user, 2026-11-20; the privacy page says so). */
export const PUZZLE_KEEP_DAYS = 30;
/** Summaries remembered, so the "Continue a puzzle" list needn't read whole puzzles each time. */
const SUMMARIES_KEPT = 2000;
/**
 * Reads of saves out at once, across the whole server. On a stalled shared disk each one holds
 * one of Node's few file threads (16 here, shared with the site's own files) until the disk comes
 * back, so past this many the next is answered "not now" (StoreBusy) instead of waiting too.
 */
const READS_AT_ONCE = 4;

/** The disk is busy (or stalled): try again in a moment. Not the same as "there's no such save". */
export class StoreBusy extends Error {
  constructor() {
    super('puzzle store busy');
  }
}

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
/** A new save's id: unguessable, as knowing one is all it takes to carry the puzzle on. */
export function newPuzzleId(int: (n: number) => number = randomInt): string {
  let id = '';
  for (let i = 0; i < 16; i++) id += ID_CHARS[int(ID_CHARS.length)];
  return id;
}

/** What a table wants its puzzle's file to become. */
interface Waiting {
  /** The table's own copy of the puzzle, which it goes on changing: this is what tells tables apart. */
  table: PuzzleState;
  /** The file's JSON, or null to delete it. */
  data: string | null;
  /** A table only automated tests or the staging site have been at. */
  test: boolean;
  savedAs?: (id: string) => void;
}

/**
 * Jigsaw saves: one small JSON file per puzzle (about 20-60 KB even at 1,000 pieces), named by
 * its unguessable id. With no folder (tests) they live in memory only, and the last save wins.
 *
 * On AWS the folder is on the shared disk (EFS), over the network: a slow moment there, or a
 * stall, mustn't stop the games. So nothing here waits on the disk on the game thread: save and
 * remove return at once (the newest version of a table's puzzle wins, written one write at a time
 * per puzzle), and reads see what's still waiting to be written.
 *
 * One save can be open at two tables (friends who did it together each carry on at home), even on
 * two servers: an old box finishing its games after an update, and the new one. Each has the whole
 * puzzle, so writing over the other's would lose their work. So a table only writes over (or
 * deletes) the file it last read or wrote; when another table has saved since, it keeps its own
 * work as a new save and goes on with that one (Claude's call, 2026-12-28).
 */
export class PuzzleStore {
  private memory = new Map<string, PuzzleState>();
  /** What each puzzle's file should become, in turn: the newest from each table that has it open. */
  private waiting = new Map<string, Waiting[]>();
  /** The file as each table last read or wrote it. Something else there now is another table's. */
  private seen = new WeakMap<PuzzleState, string>();
  /** Tables whose puzzle has a new id that hasn't been written yet, so they haven't been told it. */
  private untold = new WeakSet<PuzzleState>();
  private writing = new Map<string, Promise<void>>();
  /** Summaries by id, good while the file's `stamp` (time and size) stays the same. */
  private summaries = new Map<string, { stamp: string; summary: PuzzleSummary }>();
  /** Reads of the disk out right now (see READS_AT_ONCE). */
  private reads = 0;

  constructor(
    private dir: string | null,
    /** A save that couldn't be written (for the problem feed; `test`: a test table's, left out of it). */
    private saveFailed?: (err: unknown, o: { test: boolean }) => void,
  ) {
    if (dir) fs.mkdirSync(dir, { recursive: true });
  }

  private file(id: string) {
    return path.join(this.dir!, `${id}.json`);
  }

  /**
   * Save a table's puzzle: always the same object from one table, as load gave it or as it was
   * dealt. If another table has saved it since, `state` gets a new id, and `savedAs` hears it once
   * it's on the disk: a page that hears looks for it at once, maybe by way of another server, and
   * forgets one that isn't there. `test`: from a table only automated tests or
   * the staging site have been at.
   */
  save(state: PuzzleState, o: { test?: boolean; savedAs?: (id: string) => void } = {}) {
    if (!isPuzzleId(state.id)) return;
    if (!this.dir) this.memory.set(state.id, structuredClone(state));
    else this.queue({ table: state, data: JSON.stringify(state), test: !!o.test, savedAs: o.savedAs }); // JSON now: the game carries on changing it
  }

  /** Delete a table's puzzle (fine if it was never saved), unless another table has saved it since. */
  remove(state: PuzzleState) {
    if (!isPuzzleId(state.id)) return;
    if (!this.dir) this.memory.delete(state.id);
    else this.queue({ table: state, data: null, test: false });
  }

  private queue(w: Waiting) {
    const id = w.table.id;
    const line = this.waiting.get(id) ?? [];
    const i = line.findIndex((x) => x.table === w.table);
    if (i < 0) line.push(w);
    else line[i] = w;
    this.waiting.set(id, line);
    this.summaries.delete(id);
    if (!this.writing.has(id)) this.writing.set(id, this.writeAll(id, line));
  }

  private async writeAll(id: string, line: Waiting[]) {
    while (line.length) {
      const w = line[0];
      await this.write(id, w, line);
      if (line[0] === w) line.shift(); // (if not, it changed meanwhile: write that too)
    }
    // (No await from here on, so nothing can queue in between.)
    this.waiting.delete(id);
    this.writing.delete(id);
    this.summaries.delete(id);
  }

  /** Write (or delete) the file for the first in `line`, `w`, if it's still as that table last saw it. */
  private async write(id: string, w: Waiting, line: Waiting[]) {
    const { table, data } = w;
    if (data === null && !this.seen.has(table)) return; // never saved
    const file = this.file(id);
    const tmp = `${file}.${randomUUID().slice(0, 8)}.tmp`;
    try {
      // What's in the file says whether another table has saved, wherever that table is. (Two
      // servers that both look, then both write, in the same few milliseconds still cross, and the
      // last one wins: too rare to be worth locks on a shared disk. On one server they take turns.)
      const there = await fs.promises.readFile(file, 'utf8').catch((err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return null; // finished at another table, or never saved: free to use
        throw err;
      });
      if (there !== null && there !== this.seen.get(table)) {
        // Another table's. (Nothing to keep if this one has finished the puzzle, maybe just now.)
        if (line[0].data !== null) this.saveApart(line.shift()!);
        return;
      }
      if (data === null) {
        // (Already gone is as good. If the disk wouldn't, it's still this table's to delete, and the
        // next remove tries again: a finished puzzle is asked for again as it's put away.)
        await fs.promises.unlink(file).catch((err: NodeJS.ErrnoException) => {
          if (err.code !== 'ENOENT') throw err;
        });
        this.seen.delete(table);
        return;
      }
      // Write then rename, so a crash mid-write never leaves half a file. If the disk can't be
      // written, the puzzle plays on and the next save tries again.
      await fs.promises.writeFile(tmp, data);
      await fs.promises.rename(tmp, file);
      this.seen.set(table, data);
      if (this.untold.delete(table)) w.savedAs?.(id);
    } catch (err) {
      if (data === null) return;
      console.error(`Couldn't save puzzle ${id}:`, err);
      try {
        this.saveFailed?.(err, { test: w.test });
      } catch {
        /* never the save's problem */
      }
      await fs.promises.unlink(tmp).catch(() => {});
    }
  }

  /** Another table has this puzzle's file now: this table's work goes in a new one, from here on. */
  private saveApart(w: Waiting) {
    const { table } = w;
    table.id = newPuzzleId();
    this.seen.delete(table);
    this.untold.add(table);
    this.queue({ ...w, data: JSON.stringify(table) });
  }

  /** Resolves once everything saved or removed so far is on disk. */
  async flush(): Promise<void> {
    while (this.writing.size) await Promise.all(this.writing.values());
  }

  /** One look at the disk, if fewer than READS_AT_ONCE are out; otherwise StoreBusy at once. */
  private async read<T>(work: () => Promise<T>): Promise<T> {
    if (this.reads >= READS_AT_ONCE) throw new StoreBusy();
    this.reads++;
    try {
      return await work();
    } finally {
      this.reads--;
    }
  }

  /** The save, or null if there's none (or it's damaged). Rejects with StoreBusy: try again later. */
  async load(id: string): Promise<PuzzleState | null> {
    if (!isPuzzleId(id)) return null;
    if (!this.dir) {
      const s = this.memory.get(id);
      return s ? structuredClone(s) : null;
    }
    // (One waiting to be deleted is still read: it may turn out to be another table's, and stay.)
    let text = this.waiting.get(id)?.find((w) => w.data !== null)?.data;
    try {
      text ??= await this.read(() => fs.promises.readFile(this.file(id), 'utf8'));
      const s = JSON.parse(text) as PuzzleState;
      if (!valid(s)) return null;
      this.seen.set(s, text);
      return s;
    } catch (err) {
      if (err instanceof StoreBusy) throw err;
      return null;
    }
  }

  /** What the "Continue a puzzle" list shows of a save, or null if there's none. Rejects with StoreBusy: try again later. */
  async summary(id: string): Promise<PuzzleSummary | null> {
    if (!isPuzzleId(id)) return null;
    let stamp: string | null = null;
    if (this.dir && !this.waiting.has(id)) {
      try {
        const st = await this.read(() => fs.promises.stat(this.file(id)));
        stamp = `${st.mtimeMs}:${st.size}`;
      } catch (err) {
        if (err instanceof StoreBusy) throw err;
        this.summaries.delete(id);
        return null;
      }
      const known = this.summaries.get(id);
      if (known?.stamp === stamp) return known.summary;
    }
    const s = await this.load(id);
    if (!s) return null;
    const summary: PuzzleSummary = {
      id: s.id,
      image: s.image,
      imageFile: s.imageFile,
      title: s.title,
      pieces: s.pieces.length,
      progress: puzzleProgress(s.pieces, s.locked),
      updatedAt: s.updatedAt,
      done: s.doneAt !== null,
    };
    if (stamp !== null && !this.waiting.has(id)) {
      if (this.summaries.size >= SUMMARIES_KEPT) this.summaries.clear();
      this.summaries.set(id, { stamp, summary });
    }
    return summary;
  }

  /**
   * Delete saves nobody has touched in a long time, going by the files' dates alone. (Finished ones
   * went when they were finished, and untouched ones were never saved. It doesn't look inside for
   * either: a mistake in what counts as one would delete everyone's at once.) Returns how many went.
   */
  async sweep(nowMs: number, keepDays = PUZZLE_KEEP_DAYS): Promise<number> {
    const cutoff = nowMs - keepDays * 86_400_000;
    let removed = 0;
    if (!this.dir) {
      for (const [id, s] of this.memory) if (s.updatedAt < cutoff && this.memory.delete(id)) removed++;
      return removed;
    }
    for (const name of await fs.promises.readdir(this.dir)) {
      // (.tmp: half a save, left by a box that stopped mid-write.)
      const saved = name.endsWith('.json');
      if (!saved && !name.endsWith('.tmp')) continue;
      const id = name.split('.')[0];
      const full = path.join(this.dir, name);
      try {
        const old = (await fs.promises.stat(full)).mtimeMs < cutoff;
        if (!old || this.waiting.has(id)) continue; // being saved right now: leave it
        await fs.promises.unlink(full);
        this.summaries.delete(id);
        if (saved) removed++;
      } catch {
        /* already gone */
      }
    }
    return removed;
  }
}

/** Saves are written by us, but check the shape before trusting a file. */
function valid(s: PuzzleState): boolean {
  if (!s || !isPuzzleId(s.id) || typeof s.image !== 'string' || typeof s.imageFile !== 'string') return false;
  if (!Number.isInteger(s.cols) || !Number.isInteger(s.rows) || s.cols < 2 || s.rows < 2 || s.cols * s.rows > 1200) return false;
  if (!Array.isArray(s.pieces) || s.pieces.length !== s.cols * s.rows) return false;
  if (!s.pieces.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isInteger(p.g))) return false;
  if (s.moved !== undefined && typeof s.moved !== 'boolean') return false;
  return Array.isArray(s.locked) && Number.isFinite(s.width) && Number.isFinite(s.height) && Number.isInteger(s.seed);
}
