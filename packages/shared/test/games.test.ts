import { describe, expect, it } from 'vitest';
import { GAMES, gameForPath, gameInfo, hasSetup, isOffered, isStagingHost, seatForNewcomer } from '../src/games';

describe('games offered on staging only', () => {
  it('the staging site and your own computer count as staging; the live site does not', () => {
    for (const h of ['staging.gamesdrawer.com', 'STAGING.gamesdrawer.com', 'localhost', 'app.localhost', '127.0.0.1', '[::1]']) expect(isStagingHost(h), h).toBe(true);
    for (const h of ['gamesdrawer.com', 'www.gamesdrawer.com', 'notstaging.gamesdrawer.com', 'gamesdrawer.com.staging.example', '', '10.0.0.5']) expect(isStagingHost(h), h).toBe(false);
  });

  it('a game on staging only is not offered, and has no page, on the live site', () => {
    const info = gameInfo('river');
    const was = info.offered;
    try {
      info.offered = 'staging';
      expect(isOffered('river', false)).toBe(false);
      expect(isOffered('river', true)).toBe(true);
      expect(gameForPath('/river', false)).toBeNull();
      expect(gameForPath('/river', true)?.id).toBe('river');
      expect(gameForPath('/river-game', true)?.id).toBe('river');
    } finally {
      info.offered = was;
    }
  });

  it('a game switched on is offered everywhere, and one switched off nowhere', () => {
    const info = gameInfo('hearts');
    const was = info.offered;
    try {
      expect(isOffered('hearts', false)).toBe(true);
      expect(gameForPath('/hearts', false)?.id).toBe('hearts');
      info.offered = false;
      expect(isOffered('hearts', true)).toBe(false);
      expect(gameForPath('/hearts', true)).toBeNull();
    } finally {
      info.offered = was;
    }
  });

  it('every game on the live site today is switched on for everyone', () => {
    const live = GAMES.filter((g) => isOffered(g.id, false)).map((g) => g.id);
    expect(live).toEqual(['tanks', 'hearts', 'spades', 'dominoes', 'threethirteen', 'mahjong', 'jigsaw', 'river', 'klondike', 'spider', 'freecell', 'pyramid']);
    expect(gameForPath('/river', false)?.id).toBe('river');
  });
});

describe('how playing a game starts', () => {
  it('Tanks, Solitaire, FreeCell and Pyramid start at once; the rest, Jigsaw too, count down once picked', () => {
    for (const id of ['tanks', 'klondike', 'freecell', 'pyramid'] as const) expect(hasSetup(id), id).toBe(false);
    for (const g of GAMES.filter((x) => !['tanks', 'klondike', 'freecell', 'pyramid'].includes(x.id))) expect(hasSetup(g.id), g.id).toBe(true);
  });
});

describe('seats for people arriving', () => {
  const seat = (taken: number[]) => seatForNewcomer([0, 1, 2, 3].map((i) => taken.includes(i)));
  it('the first sits at seat 0, the next across (2), then the sides', () => {
    expect(seat([])).toBe(0);
    expect(seat([0])).toBe(2);
    expect(seat([0, 2])).toBe(1);
    expect(seat([0, 1, 2])).toBe(3);
    expect(seat([0, 1, 2, 3])).toBeNull();
  });
  it('across from someone sitting alone first', () => {
    // (Seat 0 left: the next comes across from whoever is still there.)
    expect(seat([2])).toBe(0);
    expect(seat([1])).toBe(3);
    expect(seat([3])).toBe(1);
    expect(seat([1, 3])).toBe(0);
    expect(seat([0, 1])).toBe(2);
  });
});
