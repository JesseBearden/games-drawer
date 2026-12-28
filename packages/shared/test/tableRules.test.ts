import { describe, expect, it } from 'vitest';
import {
  changedRules,
  COMPUTER_LEVELS,
  dealDominoes,
  DOMINOES_USUAL,
  dominoesCantHave,
  dominoesComputerMove,
  DominoesRound,
  GAME_IDS,
  HEARTS_USUAL,
  HeartsRound,
  isJoker,
  isRule,
  isRuledGame,
  isTTCard,
  parseGameChoices,
  parseGameInput,
  parseClientMessage,
  Rng,
  roundToFive,
  RULE_CHOICES,
  RULED_GAMES,
  rulesFor,
  scoreSpadesHand,
  SPADES_USUAL,
  spadesComputerBid,
  spadesComputerPlay,
  SpadesRound,
  spadesWinners,
  THREE_THIRTEEN_USUAL,
  ThreeThirteenRound,
  ttComputerDiscard,
  ttComputerTakesDiscard,
  ttDeck,
  ttNotSeen,
  type Card,
  type DominoesRules,
  type DominoesSkill,
  type HeartsRules,
  type SpadesRules,
} from '../src';
import { dominoesGame, heartsGame, heartsHand, spadesGame, spadesHand, ttRound } from './levelGames';

/** The optional rules under Additional Settings (user, 2026-12-28): each does what it says, and the computers play by it. */
// (Seconds each. This is only for one that never ends, however busy the computer.)
const SLOW = 180_000;
const NO_NIL: SpadesRules = { ...SPADES_USUAL, nil: false };
const FREE_BAGS: SpadesRules = { ...SPADES_USUAL, bags: false };

describe('the choices', () => {
  it('start as the rules each game had before there was a choice', () => {
    expect(rulesFor('hearts')).toEqual({ target: 100, passing: true, moon: 'others' });
    expect(rulesFor('spades')).toEqual({ target: 500, bags: true, nil: true });
    expect(rulesFor('dominoes')).toEqual({ target: 250, draw: 'until', tapPass: false });
    expect(rulesFor('threethirteen')).toEqual({ jokers: true });
    for (const g of RULED_GAMES) expect(changedRules(g, rulesFor(g), 2)).toEqual([]);
  });

  it('are the ten the user picked, in four games', () => {
    expect(GAME_IDS.filter(isRuledGame)).toEqual(['hearts', 'spades', 'dominoes', 'threethirteen']);
    expect(RULED_GAMES.flatMap((g) => Object.keys(RULE_CHOICES[g]))).toHaveLength(10);
    // (Each can be its usual, and something else.)
    for (const g of RULED_GAMES) {
      const usual = rulesFor(g) as unknown as Record<string, unknown>;
      for (const [rule, values] of Object.entries(RULE_CHOICES[g])) {
        expect(values, rule).toContain(usual[rule]);
        expect(values.length, rule).toBeGreaterThan(1);
      }
    }
  });

  it('take only what a game has, from anything', () => {
    expect(rulesFor('hearts', { target: 50, passing: false, nil: false })).toEqual({ target: 50, passing: false, moon: 'others' });
    // (250 is Spades' and Dominoes', not Hearts'.)
    expect(rulesFor('hearts', { target: 250 })).toEqual(HEARTS_USUAL);
    expect(rulesFor('dominoes', { target: 150 }).target).toBe(150);
    expect(isRule('spades', 'nil', false)).toBe(true);
    for (const [rule, value] of [['nil', 0], ['target', 100], ['toString', true], ['jokers', false], [3, true]]) expect(isRule('spades', rule, value)).toBe(false);
  });

  it('say which aren’t the usual ones; drawing makes no difference with four playing Dominoes', () => {
    expect(changedRules('hearts', { moon: 'self', target: 50 }, 4)).toEqual(['target', 'moon']);
    const pass = { draw: 'none', tapPass: true };
    expect(changedRules('dominoes', pass, 3)).toEqual(['draw', 'tapPass']);
    expect(changedRules('dominoes', pass, 4)).toEqual(['tapPass']);
    expect(changedRules('dominoes', { draw: 'one' }, 2)).toEqual(['draw']);
    // (What it was before there were three: not one of them, so it's the usual.)
    expect(rulesFor('dominoes', { draw: true }).draw).toBe('until');
  });

  it('come with a game’s other choices, or one at a time, and only as what they can be', () => {
    expect(parseGameChoices({ level: 'easy', rules: { target: 50, moon: 'self' } })).toEqual({ level: 'easy', rules: { target: 50, moon: 'self' } });
    for (const rules of [null, [], 'no', { target: 75 }, { passing: 'no' }, { stakes: true }]) expect(parseGameChoices({ rules })).toBeNull();
    const send = (m: object) => parseClientMessage(JSON.stringify(m));
    expect(send({ t: 'rule', game: 'spades', rule: 'nil', value: false })).toEqual({ t: 'rule', game: 'spades', rule: 'nil', value: false });
    for (const m of [{ game: 'hearts', rule: 'nil', value: false }, { game: 'mahjong', rule: 'nil', value: false }, { game: 'spades', rule: 'nil', value: 'off' }, { rule: 'nil', value: false }]) expect(send({ t: 'rule', ...m })).toBeNull();
    expect(parseGameInput({ t: 'dm-pass', extra: 1 })).toEqual({ t: 'dm-pass' });
  });
});

describe('Hearts', () => {
  const to = (rules: Partial<HeartsRules>) => ({ ...HEARTS_USUAL, ...rules });

  it('They lose 26: a moon comes off the shooter’s score, and nobody else’s goes up', () => {
    const shot = (rules: HeartsRules) => {
      const r = new HeartsRound([[], [], [], []], 'none', rules);
      const suit = '23456789TJQKA'.split('');
      r.taken = [[], suit.map((x) => `${x}H`), ['2C'], ['3C']];
      r.taken[1].push('QS');
      return r.result();
    };
    expect(shot(to({ moon: 'self' }))).toMatchObject({ moon: 1, points: [0, -26, 0, 0], taken: [0, 26, 0, 0] });
    expect(shot(HEARTS_USUAL)).toMatchObject({ moon: 1, points: [26, 0, 26, 26] });
  });

  it('No passing: every hand goes straight to play, at every level', () => {
    for (const level of COMPUTER_LEVELS) {
      const { points } = heartsHand([level, level, level, level], 1, [0, 0, 0, 0], new Rng(4), undefined, to({ passing: false }));
      expect([26, 78]).toContain(points.reduce((a, b) => a + b, 0));
    }
  });

  it('games to 50 end there, whichever way the moon goes', () => {
    for (const moon of ['others', 'self'] as const) {
      const rng = new Rng(8);
      for (let i = 0; i < 6; i++) {
        const { scores } = heartsGame(['easy', 'medium', 'hard', 'medium'], rng, undefined, to({ target: 50, moon }));
        expect(Math.max(...scores)).toBeGreaterThanOrEqual(50);
        expect(Math.max(...scores)).toBeLessThan(50 + 26);
      }
    }
  }, SLOW);

  it('Hard goes for the moon by what it does here', () => {
    // It's far behind the leader, and two others are nearly at 100. Giving everyone 26 would end the
    // game with it losing; taking 26 off its own score wouldn't.
    const moons = (moon: HeartsRules['moon']) => {
      let n = 0;
      for (let i = 0; i < 800; i++) if (heartsHand(['hard', 'medium', 'medium', 'medium'], 4, [80, 10, 90, 90], new Rng(5000 + i), undefined, to({ moon })).moon === 0) n++;
      return n;
    };
    // The same 800 deals each way, so it's exactly even if Hard stops looking at the rule. (Usually half
    // as many again. Asking for that much, on 400 deals, left no room for luck: 2026-12-28.)
    expect(moons('self')).toBeGreaterThan(moons('others'));
  }, SLOW);
});

describe('Spades', () => {
  it('games to 250 end there, and −200 still loses', () => {
    const short = { ...SPADES_USUAL, target: 250 };
    expect(spadesWinners([240, 100], short)).toBeNull();
    expect(spadesWinners([250, 100], short)).toEqual([0]);
    expect(spadesWinners([250, 100])).toBeNull();
    expect(spadesWinners([-200, 100], short)).toEqual([1]);
    const { scores } = spadesGame(['hard', 'medium', 'hard', 'easy'], new Rng(3), undefined, short);
    expect(Math.max(...scores) >= 250 || Math.min(...scores) <= -200).toBe(true);
    expect(Math.max(...scores)).toBeLessThan(500);
  });

  it('No penalty: bags are a point each, however many', () => {
    const [a] = scoreSpadesHand([2, 3, 2, 3], [4, 3, 3, 3], [8, 0], FREE_BAGS);
    expect(a).toMatchObject({ bags: 3, bagPenalty: false, points: 40 + 3 });
  });

  it('Nil off: nobody can bid 0', () => {
    const r = new SpadesRound([[], [], [], []], 3, NO_NIL);
    expect(r.bid(0, 0)).toBe(false);
    expect(r.bid(0, 1)).toBe(true);
    expect(new SpadesRound([[], [], [], []], 3).bid(0, 0)).toBe(true);
  });

  it('Nil off: no computer ever bids it, even with nothing in its hand or its partner’s big bid', () => {
    const suits = (s: string) => s.split(' ');
    const nothing = suits('2C 3C 4C 5C 2D 3D 4D 5D 2H 3H 4H 2S 3S');
    const good = suits('AC KC QC AD KD QD AH KH QH JH TH 9H 8H');
    const rest = suits('6C 7C 8C 9C TC JC 6D 7D 8D 9D TD JD 5H');
    const spades = suits('AS KS QS JS TS 9S 8S 7S 6S 5S 4S 6H 7H');
    for (const level of COMPUTER_LEVELS) {
      for (const mine of [nothing, good]) {
        const r = new SpadesRound([spades, rest, mine, mine === nothing ? good : nothing] as Card[][], 3, NO_NIL);
        r.bid(0, 12);
        r.bid(1, 1);
        const bid = spadesComputerBid(r, 2, level, { scores: [0, 0], bags: [0, 0] }, () => 0.5);
        // (12 bid already: only one trick is left for the team.)
        expect(bid, level).toBe(1);
      }
      const rng = new Rng(6);
      for (let h = 0; h < 40; h++) spadesHand([level, level, level, level], h % 4, [0, 0], [0, 0], rng, undefined, NO_NIL).forEach((t) => expect(t.nils).toEqual([]));
    }
  }, SLOW);

  it('No penalty: Medium takes a trick it doesn’t need, where it used to duck', () => {
    const last = (rules: SpadesRules) => {
      const r = new SpadesRound([['2H'], ['3H'], ['9H'], ['AH', '5H']] as Card[][], 3, rules);
      for (const s of [0, 1, 2, 3]) r.bid(s, 1);
      r.tricks = [1, 1, 1, 1];
      ['2H', '3H', '9H'].forEach((c, s) => expect(r.play(s, c)).toBe(true));
      return spadesComputerPlay(r, 3, 'medium', { scores: [0, 0], bags: [0, 0] }, () => 0.5);
    };
    expect(last(SPADES_USUAL)).toBe('5H');
    expect(last(FREE_BAGS)).toBe('AH');
  });

  it('No penalty: Hard takes more tricks past its bid than it would', () => {
    const over = (rules: SpadesRules) => {
      const rng = new Rng(21);
      let bags = 0;
      for (let h = 0; h < 80; h++) bags += spadesHand(['hard', 'medium', 'hard', 'medium'], h % 4, [100, 100], [7, 7], rng, undefined, rules)[0].bags;
      return bags;
    };
    expect(over({ ...FREE_BAGS, nil: false })).toBeGreaterThan(over(NO_NIL));
  }, SLOW);
});

describe('Dominoes', () => {
  const PASS: DominoesRules = { ...DOMINOES_USUAL, draw: 'none' };
  const ONE: DominoesRules = { ...DOMINOES_USUAL, draw: 'one' };

  it('Draw 1: one tile a turn, and if that doesn’t fit either, you pass', () => {
    // (Tiles come off the end of the boneyard.)
    const dealt = { hands: [['6-6', '0-1'], ['2-3', '4-4'], [], []], boneyard: ['5-5', '1-3'] };
    const r = new DominoesRound(dealt, { rules: ONE });
    r.play(0, '6-6', 'e');
    expect(r.mustDraw(1)).toBe(true);
    expect(r.pass(1)).toBe(false);
    expect(r.draw(1)).toBe('1-3');
    // The boneyard isn't empty, but that was their one.
    expect(r.boneyard).toEqual(['5-5']);
    expect(r.mustDraw(1)).toBe(false);
    expect(r.draw(1)).toBeNull();
    expect(r.mustPass(1)).toBe(true);
    expect(r.pass(1)).toBe(true);
    // The next player gets one of their own, and the hand goes on while anyone still draws.
    expect(r.draw(0)).toBe('5-5');
    expect(r.pass(0)).toBe(true);
    expect(r.phase).toBe('playing');
    // Nothing left to draw, and nobody can play: the lowest hand takes the other's pips.
    expect(r.mustDraw(1)).toBe(false);
    expect(r.pass(1)).toBe(true);
    expect(r.result).toEqual({ winner: 0, blocked: true, points: roundToFive(17), pips: [11, 17, 0, 0] });
  });

  it('Draw 1: a tile that fits is played, and the next turn can draw again', () => {
    const r = new DominoesRound({ hands: [['6-6', '0-1'], ['2-3', '4-4'], [], []], boneyard: ['5-5', '2-5', '2-6'] }, { rules: ONE });
    r.play(0, '6-6', 'e');
    expect(r.draw(1)).toBe('2-6');
    expect(r.mustPass(1)).toBe(false);
    expect(r.moves(1).every((m) => m.tile === '2-6')).toBe(true);
    expect(r.play(1, '2-6', r.moves(1)[0].arm)).not.toBeNull();
    expect(r.draw(0)).toBe('2-5');
    expect(r.play(0, '2-5', r.moves(0).find((m) => m.tile === '2-5')!.arm)).not.toBeNull();
    expect(r.turn).toBe(1);
  });

  it('Draw 1: whole hands never draw twice in a turn or stop with tiles still to draw, and what Hard works out is so', () => {
    let blocked = 0;
    let learned = 0;
    for (const players of [2, 3]) {
      const rng = new Rng(players);
      let drewAndPassed = 0;
      // (150 hands, so that some always end blocked, whatever the luck: 2026-12-28.)
      for (let g = 0; g < 150; g++) {
        const r = new DominoesRound(dealDominoes((n) => rng.int(0, n - 1), players), { rules: ONE });
        while (r.phase === 'playing') {
          const s = r.turn;
          const last = r.seen.at(-1);
          if (last?.did !== 'draw') {
            dominoesCantHave(r).forEach((none, seat) =>
              none.forEach((yes, pip) => {
                if (!yes) return;
                learned++;
                expect(r.hands[seat].some((t) => t.includes(String(pip)))).toBe(false);
              }),
            );
          }
          if (r.mustDraw(s)) {
            expect(last?.did === 'draw' && last.seat === s).toBe(false);
            r.draw(s);
          } else if (r.mustPass(s)) {
            if (last?.did === 'draw') drewAndPassed++;
            r.pass(s);
          } else {
            const m = dominoesComputerMove(r, s, g % 2 ? 'hard' : 'medium', [0, 0, 0, 0], () => rng.next())!;
            expect(r.play(s, m.tile, m.arm)).not.toBeNull();
          }
        }
        if (r.result!.blocked) {
          blocked++;
          expect(r.boneyard).toEqual([]);
        }
      }
      expect(drewAndPassed).toBeGreaterThan(30);
    }
    // (Rare with two: between them they hold nearly everything by then.)
    expect(blocked).toBeGreaterThan(0);
    // It does work things out (about 8,000 times here), or there was nothing to check.
    expect(learned).toBeGreaterThan(1000);
  });

  it('Pass: nothing fits, so you pass, and the tiles left over stay out of play', () => {
    const dealt = { hands: [['6-6', '0-1'], ['2-3', '4-4'], [], []], boneyard: ['5-6', '1-3'] };
    const r = new DominoesRound(dealt, { rules: PASS });
    r.play(0, '6-6', 'e');
    expect(r.mustDraw(1)).toBe(false);
    expect(r.draw(1)).toBeNull();
    expect(r.mustPass(1)).toBe(true);
    expect(r.pass(1)).toBe(true);
    expect(r.pass(0)).toBe(true);
    // Blocked: the lowest hand takes the other's pips, and nothing for the two left over.
    expect(r.result).toEqual({ winner: 0, blocked: true, points: roundToFive(13), pips: [1, 13, 0, 0] });
    expect(r.boneyard).toHaveLength(2);
  });

  it('games to 100 and 150 end there, at every level and with Uncle Matt', () => {
    for (const target of [100, 150]) {
      const rng = new Rng(2);
      for (const skill of [...COMPUTER_LEVELS, 'uncle'] as DominoesSkill[]) {
        const { scores } = dominoesGame([skill, 'medium', 'easy'], rng, undefined, { ...PASS, target });
        expect(Math.max(...scores)).toBeGreaterThanOrEqual(target);
        expect(Math.max(...scores)).toBeLessThan(target + 100);
      }
    }
  });

  it('Hard and Uncle Matt learn from every pass, and nobody ever draws', () => {
    for (const skill of ['hard', 'uncle'] as DominoesSkill[]) {
      const rng = new Rng(4);
      let hands = 0;
      let passes = 0;
      for (let g = 0; g < 20; g++) {
        const r = new DominoesRound(dealDominoes((n) => rng.int(0, n - 1), 2), { rules: PASS });
        while (r.phase === 'playing') {
          const s = r.turn;
          // What a pass showed stays true for the rest of the hand: nothing comes in to change it.
          dominoesCantHave(r).forEach((none, seat) => none.forEach((yes, pip) => yes && expect(r.hands[seat].some((t) => t.includes(String(pip)))).toBe(false)));
          if (r.mustPass(s)) {
            r.pass(s);
            passes++;
            if (r.phase === 'playing') expect(dominoesCantHave(r)[s].some((x) => x)).toBe(true);
          } else {
            const m = dominoesComputerMove(r, s, skill, [0, 0, 0, 0], () => rng.next())!;
            expect(r.play(s, m.tile, m.arm)).not.toBeNull();
          }
        }
        expect(r.seen.some((x) => x.did === 'draw')).toBe(false);
        expect(r.boneyard).toHaveLength(14);
        hands++;
      }
      expect(passes).toBeGreaterThan(hands);
    }
  });

  it.each([['passing instead of drawing', PASS], ['drawing one', ONE]])('the better ones still win more, %s', (_, rules) => {
    // Each deal played once from each seat, so two that play alike come out exactly even, which fails.
    // The limits leave about 3 times what luck usually moves them (2026-12-28), as in levels.test.ts.
    const wins = (one: DominoesSkill, others: DominoesSkill, games: number) => {
      let won = 0;
      for (let i = 0; i < games; i++) won += dominoesGame(i % 2 ? [others, one] : [one, others], new Rng(77 + (i >> 1)), undefined, { ...rules, target: 100 }).won[i % 2];
      return won / games;
    };
    expect(wins('medium', 'easy', 300)).toBeGreaterThan(0.63);
    expect(wins('hard', 'medium', 1000)).toBeGreaterThan(0.5);
    expect(wins('uncle', 'hard', 300)).toBeGreaterThan(0.55);
  }, SLOW);
});

describe('Three Thirteen', () => {
  const NONE = { jokers: false };

  it('No jokers: the two decks’ 104 cards, and only the round’s card is wild', () => {
    const deck = ttDeck(false);
    expect(deck).toHaveLength(104);
    expect(new Set(deck).size).toBe(104);
    expect(deck.every((c) => isTTCard(c) && !isJoker(c))).toBe(true);
    const r = new ThreeThirteenRound(11, 0, (n) => n - 1, [0, 1, 2, 3], NONE);
    expect(r.stock.length + r.discard.length + r.hands.flat().length).toBe(104);
    expect(r.stock.concat(r.hands.flat()).some(isJoker)).toBe(false);
  });

  it('Hard doesn’t expect jokers that aren’t there', () => {
    for (const rules of [THREE_THIRTEEN_USUAL, NONE]) {
      const rng = new Rng(3);
      for (const round of [1, 6, 11]) {
        const r = new ThreeThirteenRound(round, 0, (n) => rng.int(0, n - 1), [0, 1, 2, 3], rules);
        while (r.phase === 'playing') {
          const s = r.turn;
          // (It knows the cards others took from the discards; the rest of their hands and the pile it hasn't seen.)
          const seen = ttNotSeen(r, s);
          expect(seen.cards).toBe(seen.wild + seen.natural);
          if (!r.seen.length) expect(seen).toMatchObject({ cards: (rules.jokers ? 108 : 104) - r.hands[s].length - 1 });
          expect(seen.cards).toBeLessThanOrEqual(r.stock.length + r.hands.flat().length - r.hands[s].length);
          if (r.step === 'draw') r.draw(s, ttComputerTakesDiscard(r, s, 'hard', () => rng.next()) ? 'discard' : 'stock');
          else r.throwAway(s, ttComputerDiscard(r, s, 'hard', () => rng.next()));
        }
      }
    }
  });

  it('rounds finish without them, at every level', () => {
    for (const level of COMPUTER_LEVELS) {
      const rng = new Rng(12);
      for (let round = 1; round <= 11; round++) expect(ttRound([level, level], round, rng, undefined, NONE).out).not.toBeNull();
    }
  });
});
