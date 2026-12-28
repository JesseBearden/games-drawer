import { describe, expect, it } from 'vitest';
import { EMPTY_TABLE_MS, type MemberInfo } from '@tank/shared';
import { FriendsAway } from '../src/friendsAway';

const person = (id: string, connected = true): MemberInfo => ({ id, name: id, color: 0, connected });
const mia = person('mia');

describe('a friend who has dropped out of the game, but not left', () => {
  it('counts for as long as a table waits, from when this page saw them go', () => {
    const away = new FriendsAway();
    away.note([mia, person('liz')], 'mia', 0);
    expect(away.mayComeBack(0)).toBe(false);
    away.note([mia, person('liz', false)], 'mia', 1000);
    // (The table says who's here again as others come and go, and as Liz has been gone a while: her time goes on.)
    away.note([mia, { ...person('liz', false), gone: true, hidden: true }], 'mia', 60_000);
    expect(away.mayComeBack(1000 + EMPTY_TABLE_MS - 1)).toBe(true);
    expect(away.mayComeBack(1000 + EMPTY_TABLE_MS)).toBe(false);
  });

  it('back and gone again is a new wait', () => {
    const away = new FriendsAway();
    away.note([mia, person('liz', false)], 'mia', 0);
    away.note([mia, person('liz')], 'mia', 200_000);
    expect(away.mayComeBack(200_000)).toBe(false);
    away.note([mia, person('liz', false)], 'mia', 250_000);
    expect(away.mayComeBack(250_000 + EMPTY_TABLE_MS - 1)).toBe(true);
  });

  it('one of two is enough, and someone who has left the table isn’t waited for', () => {
    const away = new FriendsAway();
    away.note([mia, person('liz', false)], 'mia', 0);
    away.note([mia, person('liz', false), person('robin', false)], 'mia', 100_000);
    expect(away.mayComeBack(EMPTY_TABLE_MS)).toBe(true);
    away.note([mia, person('liz', false)], 'mia', EMPTY_TABLE_MS);
    expect(away.mayComeBack(EMPTY_TABLE_MS)).toBe(false);
  });

  it('never means you, whatever the table says of your own connection', () => {
    const away = new FriendsAway();
    away.note([person('mia', false)], 'mia', 0);
    expect(away.mayComeBack(0)).toBe(false);
  });
});
