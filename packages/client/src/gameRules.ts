import { DOMINOES_RULES, type GameId } from '@tank/shared';

/**
 * Each game's Game Rules: the help sheet that the menu's Game Rules opens during the game, and
 * the Game Rules button on Game Choice's card opens for the game you're looking at, before
 * anyone has picked it. Here rather than in each game's screen so they're the same words both
 * ways, without downloading the game.
 *
 * Each sheet is a few short parts, each with a bold heading on its own line and lists where there
 * are several things (user, 2026-12-06: the long paragraphs felt crowded). American spelling.
 */

/** One part of a sheet: a heading (none for the opening lines), then its paragraphs and lists. */
const part = (heading: string | null, ...body: string[]) => `<section class="rules-part">${heading ? `<h3>${heading}</h3>` : ''}${body.join('')}</section>`;
const p = (text: string) => `<p>${text}</p>`;
const list = (...items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
const sheet = (...parts: string[]) => parts.join('');

const TAP_TWICE = part('On a phone', p('Tap a card once to lift it, and again to play it.'));

export const GAME_RULES: Record<GameId, string> = {
  tanks: sheet(
    part(null, p('Drop in from the helicopter, then aim, set your power and fire. The wind bends every shot, so watch the windsock.')),
    part('Leveling up', p('Each knock-out takes you up a level, and levels bring faster shells, driving (from level 4), triple shots and more. Level 10 wins.')),
    part('Phone or tablet', p('The buttons along the bottom turn your turret, set your power and fire. In the helicopter, Fire says <b>Drop</b>. From level 4, two more buttons drive.')),
    part('Computer', list('← and → aim', '↑ and ↓ set power', 'Space fires, and drops you from the helicopter', 'A and D drive, from level 4', 'Tab shows the scores')),
    part('Controller', list('Left stick or d-pad: aim and set power', 'A: fire, and drop from the helicopter', 'Bumpers or triggers: drive', 'View: the scores')),
  ),
  hearts: sheet(
    part(null, p('Four players, 13 cards each. Avoid hearts and the queen of spades. When someone reaches 100, the lowest score wins.')),
    part('Passing', p('Before each hand, pass 3 cards: to the left, then the right, then across, then no pass, and around again.')),
    part(
      'Playing',
      list(
        'The 2 of clubs leads the first trick.',
        'Follow suit if you can. If you can’t, play anything.',
        'No hearts or queen of spades on the first trick, unless that’s all you have.',
        'Hearts can’t be led until one has been played, unless you only have hearts.',
      ),
    ),
    part('Scoring', p('Each heart you take is 1 point, and the queen of spades is 13. Take every heart and the queen to <b>shoot the moon</b>: you score nothing and everyone else gets 26.')),
    TAP_TWICE,
  ),
  spades: sheet(
    part(null, p('You and the player across from you are a team. Spades are trump. First team to 500 wins.')),
    part('Bidding', p('Each of you bids how many tricks you’ll take, and your team’s bid is the two added together. Bid <b>Nil</b> to promise you’ll take none at all.')),
    part('Playing', list('Follow suit if you can. If you can’t, play anything: a spade beats every other suit.', 'Spades can’t be led until one has been played, unless that’s all you have.')),
    part(
      'Scoring',
      list(
        'Make your team’s bid: 10 points for each trick bid, plus 1 for each extra trick. Extra tricks are <b>bags</b>.',
        'Fall short: lose 10 points for each trick bid.',
        'Every 10 bags costs 100 points.',
        'Nil: 100 points if you take no tricks, minus 100 if you take any.',
        'A team that falls to −200 loses.',
      ),
    ),
    TAP_TWICE,
  ),
  dominoes: sheet(
    part(null, p(`All Fives: everyone starts with 7 tiles. Score when the open ends add up to a multiple of 5. First to ${DOMINOES_RULES.target} wins.`)),
    part(
      'Playing',
      list(
        'The first hand starts with the highest double. After that, whoever won the last hand starts.',
        'Play a tile that matches an open end.',
        'Nothing fits? Draw from the boneyard until something does. With four players there’s no boneyard, so you pass.',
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
    part('Controller', list('Left and right: pick a tile', 'A: play it (left and right then choose where)', 'B: cancel', 'Shoulder buttons: zoom')),
  ),
  threethirteen: sheet(
    part(null, p('Rummy in 11 rounds, with two decks and four jokers, so you may see two of the same card. Lowest total after 11 rounds wins.')),
    part(
      'Rounds and wild cards',
      p('Round 1 deals 3 cards each, round 2 deals 4, and so on up to 13. Jokers are always wild, and so is the card matching the number dealt: 3s in round 1, Kings in round 11. Wild cards wear a small star.'),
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
    part('Scoring', p('Cards left over count against you: Aces 1, number cards their number, J, Q and K 10, jokers 20.')),
  ),
  mahjong: sheet(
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
      p('You have 15 seconds, or a minute when you’re the only person at the table. <b>Pass</b> moves things along.'),
    ),
    part('Learning', p('Pick Learning at the table and every tile thrown away asks what you’d do with it, with no timer. Choose something that can’t be done and it explains why, lighting up the tiles it’s about.')),
    part('Points', p('Pick Points at the table and a hand needs at least 3 points (faan) to win. The end of each hand lists what it was worth and why.')),
    part('Good to know', list('Every Pung, Chow and Kong also shows in Messages.', 'Drag your tiles to put them in any order.', 'Tap anyone’s tiles to see their sets up close.')),
  ),
  jigsaw: sheet(
    part(null, p('Drag pieces around the table. When two fit together they snap and move as one. A group dropped where it belongs locks into the frame.')),
    part('Looking around', p('Scroll or pinch to zoom, and drag the empty table to look around. On a touch screen, a magnifier above your finger shows the piece you’re dragging; the magnifier button turns it off.')),
    part('Buttons', list('<b>Edges</b> hides the middle pieces, just for you.', '<b>Tidy</b> spreads loose pieces back around the edges.')),
    part('Saving', p('The puzzle saves as you go: pick it again under “Continue a puzzle”. A puzzle nobody plays for 30 days is cleared away.')),
    part('Your photo', p('Make a puzzle of your own picture. Only the people at this table see it, and it’s deleted when the table closes, so that puzzle isn’t saved.')),
  ),
  river: sheet(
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
    part('On your own', p('Go 10 seconds without scoring and your points drain away, faster and faster. The clock shows how long your score has stayed above zero. Play for the best score, the longest time, or both.')),
    part(
      'With two or more players',
      p('Everyone races on one river for the time picked at the table, with no draining. Highest score at the end wins. Your clock still goes back to zero with your points, so you can compare longest runs too.'),
      p('Bump other boats to knock them off course: the further you’ve paddled, the harder you hit.'),
    ),
    part('Computer players', p('Pick how many play at the table, 1 to 4, and computer players paddle the boats nobody here has. They take their time and sometimes slip up, so quick decisions beat them. Someone who joins partway takes over a computer’s boat.')),
  ),
};
