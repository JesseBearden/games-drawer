import { EMPTY_TABLE_MS, type MemberInfo } from '@tank/shared';

/**
 * Friends whose page has gone but who still have their place: a phone that locked, a tab closed by
 * mistake. The table says who isn't here, not since when, so this page notes when it saw each one go
 * (after a reload, from then). For as long as a table waits for everyone (EMPTY_TABLE_MS) they still
 * count as playing, so the game isn't ended under them (Claude's call, 2026-12-28); after that it's
 * yours to end.
 */
export class FriendsAway {
  private readonly since = new Map<string, number>();

  /** Who's at the table now, by what it last said (`me`: your own alias). */
  note(members: MemberInfo[], me: string, now = Date.now()) {
    const away = new Set(members.filter((m) => m.id !== me && !m.connected).map((m) => m.id));
    for (const id of [...this.since.keys()]) if (!away.has(id)) this.since.delete(id);
    for (const id of away) if (!this.since.has(id)) this.since.set(id, now);
  }

  /** Any of them could still be back for the game. */
  mayComeBack(now = Date.now()) {
    return [...this.since.values()].some((t) => now - t < EMPTY_TABLE_MS);
  }
}
