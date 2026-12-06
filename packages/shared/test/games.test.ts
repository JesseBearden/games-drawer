import { describe, expect, it } from 'vitest';
import { GAMES, gameForPath, gameInfo, isOffered, isStagingHost } from '../src/games';

describe('games offered on staging only', () => {
  it('the staging site and your own computer count as staging; the live site does not', () => {
    for (const h of ['staging.gamesdrawer.com', 'STAGING.gamesdrawer.com', 'localhost', 'app.localhost', '127.0.0.1', '[::1]']) expect(isStagingHost(h), h).toBe(true);
    for (const h of ['gamesdrawer.com', 'www.gamesdrawer.com', 'notstaging.gamesdrawer.com', 'gamesdrawer.com.staging.example', '', '10.0.0.5']) expect(isStagingHost(h), h).toBe(false);
  });

  it('River Game is on staging only: not offered, and with no page, on the live site', () => {
    expect(gameInfo('river').offered).toBe('staging');
    expect(isOffered('river', false)).toBe(false);
    expect(isOffered('river', true)).toBe(true);
    expect(gameForPath('/river', false)).toBeNull();
    expect(gameForPath('/river', true)?.id).toBe('river');
    expect(gameForPath('/river-game', true)?.id).toBe('river');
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
    expect(live).toEqual(['tanks', 'hearts', 'spades', 'dominoes', 'threethirteen', 'mahjong', 'jigsaw']);
  });
});
