import { describe, expect, it } from 'vitest';
import { boatFelts, PERSON_FELTS, personFelt, seatFelts } from '../src/felts';

describe('each person’s own felt', () => {
  it('never uses a colour that already means something', () => {
    for (const bad of ['sunflower', 'butter', 'tomato', 'cobalt', 'grass']) expect(PERSON_FELTS).not.toContain(bad);
  });

  it('follows the colour number the table gives each person', () => {
    expect([0, 1, 2, 3].map(personFelt)).toEqual(['sky', 'lilac', 'peach', 'mint']);
    expect(personFelt(PERSON_FELTS.length)).toBe('sky');
  });

  it('keeps people’s own felts in a game, and a computer whose felt a person has takes the first nobody has', () => {
    const seats = [
      { bot: true, color: 1 },
      { bot: false, color: 0 },
      { bot: true, color: 2 },
      { bot: false, color: 2 },
    ];
    // People: sky (0) and peach (2). The computer the game gave peach too takes mint, the first
    // nobody has; the other keeps its lilac.
    expect(seatFelts(seats)).toEqual(['lilac', 'sky', 'mint', 'peach']);
  });

  it('keeps an away person’s felt while a computer plays for them', () => {
    expect(seatFelts([{ bot: false, color: 3 }, { bot: true, color: 0 }])).toEqual(['mint', 'sky']);
  });

  // The game gives Mom (sky) three computers lilac, peach and mint (server colourSeats).
  const momAndComputers = [
    { bot: false, color: 0 },
    { bot: true, color: 1 },
    { bot: true, color: 2 },
    { bot: true, color: 3 },
  ];

  it('a computer keeps its felt when someone sits down in another computer’s seat mid-game', () => {
    expect(seatFelts(momAndComputers)).toEqual(['sky', 'lilac', 'peach', 'mint']);
    // A friend whose felt is blush (4) takes the peach computer's seat: lilac and mint stay.
    const after = momAndComputers.map((s, i) => (i === 2 ? { bot: false, color: 4 } : s));
    expect(seatFelts(after)).toEqual(['sky', 'lilac', 'blush', 'mint']);
  });

  it('a computer keeps its felt when someone leaves mid-game and a computer takes their seat', () => {
    // Mom and Liz (lilac) sat across; the computers between them are peach and mint, and Liz's seat
    // was given blush for a computer to take over.
    const before = [
      { bot: false, color: 0 },
      { bot: true, color: 2 },
      { bot: false, color: 1 },
      { bot: true, color: 3 },
    ];
    expect(seatFelts(before)).toEqual(['sky', 'peach', 'lilac', 'mint']);
    const after = before.map((s, i) => (i === 2 ? { bot: true, color: 4 } : s));
    expect(seatFelts(after)).toEqual(['sky', 'peach', 'blush', 'mint']);
  });

  it('only the computer whose felt a person has moves (the others don’t shuffle along)', () => {
    // Liz arrives with lilac and takes the mint computer's seat: the lilac computer moves to the
    // first felt nobody has (mint, now free), and peach stays.
    const after = momAndComputers.map((s, i) => (i === 3 ? { bot: false, color: 1 } : s));
    expect(seatFelts(after)).toEqual(['sky', 'mint', 'peach', 'lilac']);
  });

  it('leaves out seats not in play (Dominoes for two): the computer playing keeps its own felt', () => {
    const forTwo = [
      { bot: false, color: 0, playing: true },
      { bot: true, color: 1, playing: false },
      { bot: true, color: 1, playing: true },
      { bot: true, color: 3, playing: false },
    ];
    expect(seatFelts(forTwo)[2]).toBe('lilac');
  });

  it('River Game: a computer’s boat keeps its felt mid-race', () => {
    // Liz (sky), Ann (lilac) and two computers the game gave peach (2) and mint (3).
    expect(boatFelts([{ bot: false, color: 0 }, { bot: false, color: 1 }, { bot: true, color: 2 }, { bot: true, color: 3 }])).toEqual(['sky', 'lilac', 'peach', 'mint']);
    // Ann leaves: the computers stay peach and mint (in seat order they'd have become lilac and peach).
    expect(boatFelts([{ bot: false, color: 0 }, { bot: true, color: 2 }, { bot: true, color: 3 }])).toEqual(['sky', 'peach', 'mint']);
    // A person whose table colour comes round again to a computer's felt: the computer moves.
    expect(boatFelts([{ bot: false, color: 9 }, { bot: true, color: 1 }])).toEqual(['lilac', 'sky']);
  });
});
