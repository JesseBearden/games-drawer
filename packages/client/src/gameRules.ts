import { changedRules, DOMINOES_USUAL, HEARTS_USUAL, isRuledGame, rulesFor, solRulesFor, SPADES_USUAL, type ComputerLevel, type GameId, type MjRules, type RuledGame, type RulesOf, type RuleValue, type SolRules, type TableRules } from '@tank/shared';
import { aboutComputers } from './levelChoice';

/**
 * Each game's Game Rules: the help sheet that the menu's Game Rules opens during the game, and
 * the How to play fold on the game's page. Here rather than in each game's
 * screen so they're the same words both ways, without downloading the game.
 *
 * Each sheet is a few short parts, each with a bold heading on its own line and lists where there
 * are several things (user, 2026-12-06: the long paragraphs felt crowded). American spelling.
 *
 * They're written for the game as it's set up (user, 2026-12-28: "update the game rules so they real
 * time match what is in the game"): on its page they change as the choices do, and during the game
 * they're that game's own. So nothing here says what another choice would have done.
 */

/** One part of a sheet: a heading (none for the opening lines), then its paragraphs and lists. */
const part = (heading: string | null, ...body: string[]) => `<section class="rules-part">${heading ? `<h3>${heading}</h3>` : ''}${body.join('')}</section>`;
const p = (text: string) => `<p>${text}</p>`;
const list = (...items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
const sheet = (...parts: string[]) => parts.join('');

/** How a game is set up, as far as its rules go. What's left out is the game's usual. */
export interface Playing {
  /** How many are playing, computers too. */
  players?: number;
  /** The rules under Additional Settings. */
  rules?: TableRules | RulesOf[RuledGame];
  mahjong?: MjRules;
  /** River Game: how long a timed round is. */
  minutes?: number;
  /** River Game: how good the computers are, or null with none playing. */
  level?: ComputerLevel | null;
  /** Spider's suits. */
  suits?: number;
  /** A solitaire game's own rules. Undo and Hint are left out while you watch someone else's. */
  sol?: Partial<SolRules>;
}

const TAP_TWICE = part('On a phone', p('Tap a card once to lift it, and again to play it.'));

/** The parts every solitaire game ends with: the buttons that are on, and watching someone. */
function solitaireEnd(r: SolRules): string[] {
  return [
    ...(r.undo ? [part('Undo', p('<b>Undo</b> in the bottom corner takes back your last move, as many times as you like.'))] : []),
    ...(r.hint ? [part('Hint', p(`<b>Hint</b> in the bottom corner points out a good move, and leaves it to you to make.${r.hint === true ? '' : r.hint === 1 ? ' You get one each game.' : ` You get ${r.hint} each game, and the button says how many are left.`}`))] : []),
    part('Watching', p('Tap someone’s name at the top to watch their game, and <b>Back to my game</b> to return. <b>Deal again</b> in the menu starts you a new game.')),
  ];
}

/** Solitaire and Pyramid: what happens when the pile runs out. */
const pileAgain = (r: SolRules) =>
  ({
    0: 'When the pile runs out, tap the empty spot to turn it all back over, as many times as you like.',
    1: 'You go through it once: when the pile runs out, that’s it.',
    3: 'When the pile runs out, tap the empty spot to turn it all back over. You can do that twice, and the number on the spot says how many times are left.',
  })[r.trips];

const SHEETS: Record<GameId, (g: Playing) => string> = {
  tanks: () =>
    sheet(
      part(null, p('Drop in from the helicopter, then aim, set your power and fire. The wind bends every shot, so watch the windsock.')),
      part('Leveling up', p('Each knock-out takes you up a level, and levels bring faster shells, driving (from level 4), triple shots and more. Level 10 wins.')),
      part('Phone or tablet', p('The buttons along the bottom turn your turret, set your power and fire. In the helicopter, Fire says <b>Drop</b>. From level 4, two more buttons drive.')),
      part('Computer', list('← and → aim', '↑ and ↓ set power', 'Space fires, and drops you from the helicopter', 'A and D drive, from level 4', 'Tab shows the scores')),
    ),
  hearts: (g) => {
    const r = rulesFor('hearts', g.rules as TableRules);
    return sheet(
      part(null, p(`Four players, 13 cards each. Avoid hearts and the queen of spades. When someone reaches ${r.target}, the lowest score wins.`)),
      r.passing ? part('Passing', p('Before each hand, pass 3 cards: to the left, then the right, then across, then no pass, and around again.')) : '',
      part(
        'Playing',
        list(
          'The 2 of clubs leads the first trick.',
          'Follow suit if you can. If you can’t, play anything.',
          'No hearts or queen of spades on the first trick, unless that’s all you have.',
          'Hearts can’t be led until one has been played, unless you only have hearts.',
        ),
      ),
      part('Scoring', p(`Each heart you take is 1 point, and the queen of spades is 13. Take every heart and the queen to <b>shoot the moon</b>: ${r.moon === 'self' ? '26 comes off your score, and nobody else gets any points' : 'you score nothing and everyone else gets 26'}.`)),
      TAP_TWICE,
    );
  },
  spades: (g) => {
    const r = rulesFor('spades', g.rules as TableRules);
    return sheet(
      part(null, p(`You and the player across from you are a team. Spades are trump. First team to ${r.target} wins.`)),
      part('Bidding', p(`Each of you bids how many tricks you’ll take, and your team’s bid is the two added together. ${r.nil ? 'Bid <b>Nil</b> to promise you’ll take none at all.' : 'The lowest bid is 1.'}`)),
      part('Playing', list('Follow suit if you can. If you can’t, play anything: a spade beats every other suit.', 'Spades can’t be led until one has been played, unless that’s all you have.')),
      part(
        'Scoring',
        list(
          'Make your team’s bid: 10 points for each trick bid, plus 1 for each extra trick. Extra tricks are <b>bags</b>.',
          'Fall short: lose 10 points for each trick bid.',
          ...(r.bags ? ['Every 10 bags costs 100 points.'] : []),
          ...(r.nil ? ['Nil: 100 points if you take no tricks, minus 100 if you take any.'] : []),
          'A team that falls to −200 loses.',
        ),
      ),
      TAP_TWICE,
    );
  },
  dominoes: (g) => {
    const r = rulesFor('dominoes', g.rules as TableRules);
    const pass = r.tapPass ? 'tap <b>Pass</b>' : 'your turn passes by itself';
    const Pass = pass[0].toUpperCase() + pass.slice(1);
    const nothingFits =
      (g.players ?? 4) >= 4
        ? `Nothing fits? ${Pass}. With four players every tile is dealt, so there’s nothing to draw.`
        : r.draw === 'until'
          ? `Nothing fits? Draw from the boneyard until something does. If it’s empty, ${pass}.`
          : r.draw === 'one'
            ? `Nothing fits? Draw one tile from the boneyard. If that doesn’t fit either, or the boneyard’s empty, ${pass}.`
            : `Nothing fits? ${Pass}. Nobody draws: the tiles left over stay out of play.`;
    return sheet(
      part(null, p(`All Fives: everyone starts with 7 tiles. Score when the open ends add up to a multiple of 5. First to ${r.target} wins.`)),
      part(
        'Playing',
        list(
          'The first hand starts with the highest double. After that, whoever won the last hand starts.',
          'Play a tile that matches an open end.',
          nothingFits,
        ),
      ),
      part('The spinner', p('The first double played is the spinner. Once both of its sides have tiles, you can play off its other two sides too.')),
      part(
        'Scoring',
        list(
          'After you play, add up the open ends. If they make 5, 10, 15 or any multiple of 5, you score that many.',
          'A double on an end counts both halves.',
          'Go out first to score everyone’s leftover pips, rounded to the nearest 5.',
          'If nobody can play, the lowest hand scores everyone else’s pips the same way.',
        ),
      ),
      part('Seeing the board', p('Pinch to zoom (on a computer, use the mouse wheel), then drag to look around.')),
    );
  },
  threethirteen: (g) => {
    const { jokers } = rulesFor('threethirteen', g.rules as TableRules);
    return sheet(
      part(null, p(`Rummy in 11 rounds, with two decks${jokers ? ' and four jokers' : ''}, so you may see two of the same card. Lowest total after 11 rounds wins.`)),
      part(
        'Rounds and wild cards',
        p(`Round 1 deals 3 cards each, round 2 deals 4, and so on up to 13. ${jokers ? 'Jokers are always wild, and so is the card matching the number dealt' : 'The card matching the number dealt is wild'}: 3s in round 1, Kings in round 11. Wild cards wear a small star.`),
      ),
      part(
        'Your turn',
        list(
          'Tap the pile or the discards to take a card.',
          'Tap a card to lift it, and tap it again to throw it away. It can’t be the card you just took from the discards.',
          'Drag your cards to arrange them however you like.',
        ),
      ),
      part(
        'Sets and runs',
        list(
          'A set is three or more of a kind.',
          'A run is three or more in a row in one suit. Aces are low: A, 2, 3.',
          'Cards in a set or run are tinted green. <b>Left over</b>, beside Scores, shows what you’d score if the round ended now.',
        ),
      ),
      part('Going out', p('When every card but one fits, <b>Go out</b> lights up. Everyone else then gets one last turn.')),
      part('Scoring', p(`Cards left over count against you: Aces 1, number cards their number, J, Q and K 10${jokers ? ', jokers 20' : ''}.`)),
    );
  },
  mahjong: ({ mahjong: r }) =>
    sheet(
      part(null, p('Make four sets and a pair before anyone else.')),
      part('Sets', list('<b>Pung</b>: three alike', '<b>Kong</b>: four alike', '<b>Chow</b>: three in a row in one suit', 'Winds and dragons only make Pungs and Kongs.')),
      part(
        'Your turn',
        p('Draw a tile (it says <b>New</b>), then tap the tile you want to throw away and tap <b>Discard</b>, or tap it twice. Flowers and seasons are set aside and replaced for you.'),
      ),
      part(
        'Taking a discard',
        p('When someone throws away a tile you can use, buttons appear:'),
        list('<b>Pung</b> or <b>Kong</b>, from anyone', '<b>Chow</b>, only from the player on your left', '<b>Mahjong</b>, when it finishes your hand'),
        p(`${r?.learning ? 'There’s no timer.' : 'You have 15 seconds, or a minute when you’re the only person at the table.'} <b>Pass</b> moves things along.`),
      ),
      r?.learning
        ? part('Learning', p('Every tile thrown away asks what you’d do with it. Choose something that can’t be done and it explains why, lighting up the tiles it’s about.'))
        : r?.points
          ? part('Points', p(`A hand needs at least 3 points (faan) to win. The end of each hand lists what it was worth and why. ${r.full ? 'You play four rounds, one for each wind.' : 'You play until everyone has dealt.'}`))
          : part('Winning', p('Any four sets and a pair wins. The table counts who won each hand.')),
      part('Good to know', list('Every Pung, Chow and Kong also shows in Messages.', 'Drag your tiles to put them in any order.', 'Tap anyone’s tiles to see their sets up close.')),
    ),
  jigsaw: () =>
    sheet(
      part(null, p('Drag pieces around the table. When two fit together they snap and move as one. A group dropped where it belongs locks into the frame.')),
      part('Looking around', p('Scroll or pinch to zoom, and drag the empty table to look around. On a touch screen, a magnifier above your finger shows the piece you’re dragging; the magnifier button turns it off.')),
      part('Buttons', list('<b>Edges</b> hides the middle pieces, just for you.', '<b>Tidy</b> gathers loose pieces close around the picture, near the gaps still to fill.')),
      part('Saving', p('The puzzle saves as you go: pick it again under “Continue a puzzle”. A puzzle nobody plays for 30 days is cleared away.')),
      part('Your photo', p('Make a puzzle of your own picture. Only the people at this table see it, and it’s deleted when the table closes, so that puzzle isn’t saved.')),
    ),
  river: (g) => {
    const race = (g.players ?? 1) >= 2;
    return sheet(
      part(null, p('Tap the water to paddle there, or tap a piece of litter to go and pick it up.')),
      part(
        'Never two alike in a row',
        p('Every piece is one of five kinds (cans, produce, shoes, pool toys, balls) and one of three colors (red, yellow, green). If you pick up two in a row that share a kind or a color, your score goes back to zero.'),
      ),
      part(
        'Quick decisions score more',
        p('What counts is how soon after your last pickup you tap the next piece. Paddling there doesn’t count.'),
        list('Within 1.5 seconds: it’s worth double (1, 1, 2, 4, 8, up to 256).', 'Within 3 seconds: it climbs half as fast.', 'Within 5 seconds: it drops back a step.', 'Any slower: it’s back to 1.'),
        p('“Next piece” on your scoreboard shows what it’s worth right now.'),
      ),
      race
        ? part(
            'The race',
            p(`Everyone races on one river${g.minutes ? ` for ${g.minutes} minutes` : ''}. Highest score at the end wins. Your clock goes back to zero with your points, so you can compare longest runs too.`),
            p('Bump other boats to knock them off course: the further you’ve paddled, the harder you hit.'),
          )
        : part('On your own', p('Go 10 seconds without scoring and your points drain away, faster and faster. The clock shows how long your score has stayed above zero. Play for the best score, the longest time, or both.')),
      race && g.level ? part('Computer players', p(`Computers paddle the boats nobody here has. They ${aboutComputers('river', g.level)} Someone who joins partway takes over a computer’s boat.`)) : '',
    );
  },
  klondike: (g) => {
    const r = solRulesFor('klondike', g.sol);
    return sheet(
      part(null, p('Move every card home to the four piles at the top, one suit each, from Ace up to King. Everyone at the table plays their own game.')),
      part(
        'Moving cards',
        list(
          'In the columns, build down in alternating colors: a red 6 on a black 7.',
          'You can move a card with the cards on it, as long as they’re in order.',
          'Only a King goes in an empty column.',
          'A face-down card turns over when you uncover it.',
        ),
      ),
      part('The pile', p(`${r.draw === 3 ? 'Tap the pile to turn over three cards at a time. The top one is yours to play.' : 'Tap the pile to turn over one card at a time. It’s yours to play.'} ${pileAgain(r)}`)),
      part('Tap or drag', p('Tap a card to send it where it goes best, home first. Or drag it where you want it.')),
      ...solitaireEnd(r),
    );
  },
  spider: (g) => {
    const r = solRulesFor('spider', g.sol);
    const suits = g.suits ?? 1;
    return sheet(
      part(null, p('Build each suit from King down to Ace in one column, and that run is cleared away. Clear all eight to win. Everyone at the table plays their own game.')),
      part('Suits', p(suits === 1 ? 'Every card is a spade, so all eight runs are too.' : suits === 2 ? 'There are two suits, spades and hearts: four runs of each.' : 'All four suits are in, two runs of each.')),
      part(
        'Moving cards',
        list(
          suits === 1 ? 'Put any card on one a rank higher: a 6 on any 7.' : 'Put any card on one a rank higher, whatever its suit: a 6 on any 7.',
          suits === 1 ? 'You can move a group of cards together if they’re in order.' : 'You can only move a group of cards together if they’re all one suit and in order.',
          'Any card, or group, can go in an empty column.',
          'A face-down card turns over when you uncover it.',
        ),
      ),
      part('Dealing more', p('Tap the pile to deal one more card onto every column. Every column needs at least one card first.')),
      part('Tap or drag', p('Tap a card to send it where it goes best. Or drag it where you want it.')),
      ...solitaireEnd(r),
    );
  },
  freecell: (g) => {
    const r = solRulesFor('freecell', g.sol);
    return sheet(
      part(null, p('Every card is face up from the start. Move them all home to the four piles on the right, one suit each, from Ace up to King. Everyone at the table plays their own game.')),
      part(
        'Moving cards',
        list(
          'In the columns, build down in alternating colors: a red 6 on a black 7.',
          'The four free cells on the left each hold one card while you work.',
          'Any card can go in an empty column.',
          'You can move several cards at once when there are enough free cells and empty columns to move them one by one.',
        ),
      ),
      part('Tap or drag', p('Tap a card to send it where it goes best, home first. Or drag it where you want it.')),
      ...solitaireEnd(r),
    );
  },
  pyramid: (g) => {
    const r = solRulesFor('pyramid', g.sol);
    return sheet(
      part(null, p('Take the whole pyramid apart, two cards at a time. Everyone at the table plays their own game.')),
      part(
        'Pairs that make 13',
        list(
          'Take off two cards that add up to 13: a 6 and a 7, or a 9 and a 4.',
          'An Ace counts 1, a Jack 11 and a Queen 12, so a Jack goes with a 2 and a Queen with an Ace.',
          'A King is 13 on its own, so it comes off by itself.',
          'Only a card with nothing on it can be used: both cards lying over it have to come off first.',
        ),
      ),
      part('The pile', p(`Tap the pile to turn over one card. The top one can pair with a card in the pyramid. ${pileAgain(r)}`)),
      part('Tap or drag', p('Tap a card to pick it up, then tap the one that makes 13 with it. Or drag one onto the other.')),
      ...solitaireEnd(r),
    );
  },
};

/** What a rule changed from the usual means, for "At this table". Each says plainly what it's instead of. */
const AT_THIS_TABLE: Record<RuledGame, Record<string, (value: RuleValue) => string>> = {
  hearts: {
    target: (v) => `The game ends at ${v} points, not ${HEARTS_USUAL.target}.`,
    passing: () => 'No passing: everyone plays the cards they’re dealt.',
    moon: () => 'Shoot the moon and 26 comes off your score. Nobody else gets any points.',
  },
  spades: {
    target: (v) => `First team to ${v} wins, not ${SPADES_USUAL.target}.`,
    bags: () => 'No penalty for bags: each one is just 1 point.',
    nil: () => 'No Nil: the lowest bid is 1.',
  },
  dominoes: {
    target: (v) => `First to ${v} wins, not ${DOMINOES_USUAL.target}.`,
    draw: (v) => (v === 'one' ? 'When nothing fits, you draw just 1 tile. If that doesn’t fit either, you pass.' : 'When nothing fits, you pass. Nobody draws: the tiles left over stay out of play.'),
    tapPass: () => 'When you can’t play, tap <b>Pass</b>. The table waits for you.',
  },
  threethirteen: {
    jokers: () => 'No jokers: only the card matching the number dealt is wild.',
  },
};

/**
 * A game's rules as it's set up: how it's played by every choice made for it, and first, where
 * rules under Additional Settings have been changed, a short part, "At this table", naming only those
 * (user, 2026-12-28). The rest says the same, so that part is for spotting what's different.
 */
export function rulesSheet(game: GameId, g: Playing = {}): string {
  const usual = SHEETS[game](g);
  if (!isRuledGame(game)) return usual;
  const rules = rulesFor(game, g.rules as TableRules) as unknown as Record<string, RuleValue>;
  const changed = changedRules(game, g.rules, g.players ?? 4);
  if (!changed.length) return usual;
  return part('At this table', list(...changed.map((r) => AT_THIS_TABLE[game][r](rules[r])))) + usual;
}
