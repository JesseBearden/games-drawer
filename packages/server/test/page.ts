import type { GameChoices, GameId, ServerMessage } from '@tank/shared';
import { defaultChoices, keepTableChoices, picksWith } from '../../client/src/choices';
import type { Room } from '../src/room';

/**
 * Someone's page, as far as picking a game goes: it sends the game's choices as the page has them
 * (shell.ts), and none only if it has none of its own yet. A test that always picks with none sees only
 * what the server remembers, and missed that a real page's pick put the usual choices back (2026-12-28).
 */
export class Page {
  private readonly choices = new Map<GameId, GameChoices>();
  private read = 0;

  constructor(
    private readonly room: Room,
    private readonly session: string,
    /** Everything the table has sent this person. */
    private readonly sent: ServerMessage[],
  ) {}

  private hear() {
    for (; this.read < this.sent.length; this.read++) {
      const m = this.sent[this.read];
      if (m.t === 'welcome' || m.t === 'table') keepTableChoices(this.choices, m.table);
    }
  }

  /** A game's choices, as its page shows them before it's picked. */
  shows(game: GameId): GameChoices {
    this.hear();
    return this.choices.get(game) ?? defaultChoices(game);
  }

  /** Something chosen on a game's page before it's picked. */
  choose(game: GameId, change: GameChoices) {
    this.choices.set(game, { ...this.shows(game), ...change });
  }

  /** Play <game> with everyone. */
  pick(game: GameId) {
    const shown = this.shows(game);
    const choices = picksWith(game, this.choices.get(game) ?? null, shown);
    this.room.handle(this.session, choices ? { t: 'pick', game, choices } : { t: 'pick', game });
  }
}
