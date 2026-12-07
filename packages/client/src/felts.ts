/**
 * Each person's own felt (a trial, the user's idea, 2026-11-22): their name tag on Your table, the
 * seat they pick there, and their name tag in a game (every card and tile game). It comes from the colour
 * number the table gives everyone as they arrive (kept if they drop out and come back; computer
 * players get the free ones), so it stays with the name and everyone sees the same.
 *
 * Only light felts the dark ink reads on, and never yellow (whose turn it is), red (something's
 * off), cobalt (a button) or grass (it would vanish into the green table). The first four are the
 * ones a table of four usually gets.
 */
export const PERSON_FELTS = ['sky', 'lilac', 'peach', 'mint', 'blush', 'kraft', 'white', 'dove'] as const;

export type PersonFelt = (typeof PERSON_FELTS)[number];

export function personFelt(color: number): PersonFelt {
  const n = PERSON_FELTS.length;
  return PERSON_FELTS[((Math.trunc(color) % n) + n) % n];
}

/**
 * The felt for each seat in a card or tile game, River Game's rule (boatFelts): a person keeps their
 * own (even while away and a computer plays for them), and a computer keeps the felt of the colour
 * the game gave it. The game gives computers the colours nobody has once everyone there at the start
 * has sat down (server games/types.ts colourSeats), so four players usually get the first four, and
 * a computer's felt doesn't change when someone sits down or leaves mid-game. Only if a person has
 * that felt too (someone arriving later, or table colours past the eighth coming round again) does
 * it take the first one nobody has; the other computers stay as they are. A seat not in play
 * (`playing: false`: Dominoes or Three Thirteen for two or three) takes no part. Worked out from the
 * game's view, so everyone sees the same.
 */
export function seatFelts(seats: readonly { bot: boolean; color: number; playing?: boolean }[]): PersonFelt[] {
  const felts = seats.map((s) => personFelt(s.color));
  const counts = (i: number) => seats[i].playing !== false;
  const taken = new Set(felts.filter((_, i) => counts(i) && !seats[i].bot));
  const moving: number[] = [];
  seats.forEach((s, i) => {
    if (!s.bot || !counts(i)) return;
    if (taken.has(felts[i])) moving.push(i);
    else taken.add(felts[i]);
  });
  for (const i of moving) {
    const f = PERSON_FELTS.find((x) => !taken.has(x)) ?? felts[i];
    taken.add(f);
    felts[i] = f;
  }
  return felts;
}

/**
 * River Game's boats. A person keeps their own felt; a computer keeps the felt of the colour the
 * game gave it (the first one nobody had), so it doesn't change mid-race when someone takes over
 * another computer's boat. Only if someone here has that felt too (table colours past the eighth
 * come round again) does it take the first one nobody has.
 */
export function boatFelts(boats: readonly { bot: boolean; color: number }[]): PersonFelt[] {
  const taken = new Set(boats.filter((b) => !b.bot).map((b) => personFelt(b.color)));
  return boats.map((b) => {
    let f = personFelt(b.color);
    if (!b.bot) return f;
    if (taken.has(f)) f = PERSON_FELTS.find((s) => !taken.has(s)) ?? f;
    taken.add(f);
    return f;
  });
}
