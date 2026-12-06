import { DOMINOES_RULES, type GameId } from '@tank/shared';

/**
 * Each game's Game Rules: the help sheet that the menu's Game Rules opens during the game, and
 * the Game Rules button on Game Choice's card opens for the game you're looking at, before
 * anyone has picked it. Here rather than in each game's screen so they're the same words both
 * ways, without downloading the game.
 */
export const GAME_RULES: Record<GameId, string> = {
  tanks:
    '<p>Aim, set your power and fire. The wind bends every shot, so watch the windsock. Each knock-out levels you up; level 10 wins.</p><p><b>Phone or tablet:</b> the buttons on screen aim, set power and fire.</p><p><b>Computer:</b> ←/→ aim, ↑/↓ power, Space fire, A/D move (from level 4), Tab scores.</p><p><b>Controller:</b> left stick or d-pad aims and sets power, A fires, bumpers or triggers drive, View shows scores.</p><p><b>Drop:</b> any game key or button releases you from the helicopter.</p>',
  hearts:
    '<p>Pass 3 cards, then follow suit if you can. Hearts are 1 point each, the queen of spades 13. Take them all to shoot the moon. Lowest score when someone reaches 100 wins.</p><p>On a phone, tap a card once to lift it and again to play it.</p>',
  spades:
    '<p>You and the player across are a team. Each of you bids how many tricks you’ll take (Nil means none). Follow suit if you can; spades beat everything but can’t be led until one has been played.</p><p>Make your team’s bid for 10 points a trick. Extra tricks are bags: 10 bags cost 100. First team to 500 wins.</p><p>On a phone, tap a card once to lift it and again to play it.</p>',
  dominoes:
    `<p>All Fives: play a tile that matches an open end. After you play, if the open ends add up to a multiple of 5, you score that many. Nothing fits? You pass (or draw from the boneyard, when there is one).</p><p>Go out first to score everyone’s leftover pips, rounded to the nearest 5. First to ${DOMINOES_RULES.target} wins.</p><p>Board hard to read? Pinch it to zoom (on a computer, use the mouse wheel), then drag to look around.</p><p><b>Controller:</b> left/right picks a tile, A plays it (left/right then chooses where), B cancels. The shoulder buttons zoom.</p>`,
  threethirteen:
    '<p>Round 1 deals 3 cards, round 2 deals 4, up to 13. Jokers are always wild, and so is the card matching the number dealt (3s in round 1, Kings in round 11). Wild cards wear a small star.</p>' +
    '<p>On your turn, tap the pile or the discards to take a card. Then tap a card to lift it, and tap it again to throw it away (not the card you just took from the discards).</p>' +
    '<p>Make sets (three or more of a kind) and runs (three or more in a row in one suit, Ace low). Cards already in a meld are tinted green, and Left over, beside Scores, shows the points left over (what you’d score if the round ended now). When everything but one card fits, <b>Go out</b> lights up; everyone else then gets one last turn.</p>' +
    '<p>Drag your cards to arrange them however you like. Leftover cards count against you: Aces 1, number cards their number, J/Q/K 10, jokers 20. Lowest total after 11 rounds wins.</p>',
  mahjong:
    '<p>Make four sets and a pair before anyone else. A set is a <b>Pung</b> (three alike), a <b>Kong</b> (four alike) or a <b>Chow</b> (three in a row, one suit). Winds and dragons only make Pungs and Kongs.</p><p>On your turn you draw a tile (it says <b>New</b>), then tap the tile you want to throw away and tap <b>Discard</b> (or tap it twice).</p><p>When someone throws away a tile you can use, buttons appear: <b>Pung</b> or <b>Kong</b> from anyone, <b>Chow</b> only from the player on your left, and <b>Mahjong</b> when it finishes your hand. You have 15 seconds (a minute when you’re the only person at the table); <b>Pass</b> moves things along.</p><p><b>Learning Mode:</b> every tile thrown away asks what you’d do with it, with no timer. Choose something that can’t be done and it explains why, lighting up the tiles in your hand it’s about.</p><p>Every Pung, Chow and Kong also shows in <b>Messages</b>, so you can see what the others did.</p><p>Flowers and seasons are set aside and replaced. Drag your tiles to put them in any order. Tap anyone’s tiles to see their sets up close.</p><p><b>With points:</b> a hand needs at least 3 points (faan) to win. The end of each hand lists what it was worth and why.</p>',
  jigsaw:
    '<p>Drag pieces around the table; when two fit together they snap and move as one. A group dropped where it belongs locks into the frame.</p><p>Scroll or pinch to zoom, drag the empty table to look around. <b>Edges</b> hides the middle pieces (just for you), <b>Tidy</b> spreads loose pieces back around the edges.</p><p>On a touch screen, a magnifier above your finger shows the piece you’re dragging. The magnifier button turns it off.</p><p>The puzzle saves as you go: pick it again under “Continue a puzzle”. A puzzle nobody plays for 30 days is cleared away.</p><p><b>Your photo</b> makes a puzzle of your own picture. Only the people at this table see it, and it’s deleted when the table closes, so that puzzle isn’t saved.</p>',
  river:
    '<p>Tap the water to paddle there, or tap a piece of litter to go and pick it up.</p>' +
    '<p>Every piece is one of five kinds (cans, produce, shoes, pool toys, balls) and one of three colours: red, yellow or green. <b>Never pick up two in a row that share a kind or a colour</b>, or your score goes back to zero.</p>' +
    '<p><b>Quick decisions score more.</b> What counts is how soon after your last pickup you tap the next piece (paddling there doesn’t count). Within 1.5 seconds, your next piece is worth double: 1, 1, 2, 4, 8, up to 256. Within 3 seconds it climbs half as fast; within 5 it drops back a step; any slower and it’s back to 1. “Next piece” on your scoreboard shows what it’s worth right now.</p>' +
    '<p><b>On your own:</b> go 10 seconds without scoring and your points drain away, faster and faster. The clock shows how long your score has stayed above zero. Play for the best score, the longest time, or both.</p>' +
    '<p><b>With two or more players:</b> everyone races on one river for the time picked at the table, with no draining. Highest score at the end wins. Everyone’s clock still goes back to zero with their points, so you can compare longest runs too. Bump into other boats to knock them off course: the further you’ve paddled, the harder you hit.</p>' +
    '<p><b>Computer players:</b> pick how many play at the table, 1 to 4, and computer players paddle the boats nobody here has. They take their time and sometimes slip up, so quick decisions beat them. Someone who joins partway takes over a computer’s boat.</p>',
};
