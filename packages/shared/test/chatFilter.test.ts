import { DataSet, englishDataset } from 'obscenity';
import { describe, expect, it } from 'vitest';
import { ALLOWED_WORDS, checkChat, contactIn, SLUR_WORDS } from '../src/index';

describe('chat filter', () => {
  it('None lets swearing through, Hide stars it out, Block stops the message', () => {
    expect(checkChat('well shit', 'none')).toEqual({ ok: true, text: 'well shit', censored: false });
    expect(checkChat('well shit', 'hide')).toEqual({ ok: true, text: 'well ****', censored: true });
    expect(checkChat('well shit', 'block')).toEqual({ ok: false, reason: 'swearing' });
    expect(checkChat('nice shot', 'block')).toEqual({ ok: true, text: 'nice shot', censored: false });
  });

  it('sees through disguises, and blocks the spaced-out ones it cannot star out', () => {
    expect(checkChat('sh1t', 'block').ok).toBe(false);
    expect(checkChat('SHIIIIT', 'block').ok).toBe(false);
    expect(checkChat('s h i t', 'hide')).toEqual({ ok: false, reason: 'swearing' });
    expect(checkChat('this hit was great', 'block').ok).toBe(true);
  });

  it('every slur on the always-blocked list is a word the library knows, and is blocked with the filter off', () => {
    const words = new Set<string>();
    new DataSet<{ originalWord: string }>().addAll(englishDataset).removePhrasesIf((p) => (words.add(p.metadata!.originalWord), false));
    for (const w of SLUR_WORDS) expect(words.has(w)).toBe(true);
    for (const w of SLUR_WORDS) expect(checkChat(`you ${w}`, 'none')).toEqual({ ok: false, reason: 'slur' });
  });

  it('lets everyday words that contain a blocked one through', () => {
    for (const w of [...ALLOWED_WORDS, 'Scunthorpe', 'class', 'assassin', 'flame retardant', 'booby trap', 'pass the cumin']) {
      expect(checkChat(w, 'block').ok, w).toBe(true);
    }
  });

  it('sees through punctuation, look-alike letters, accents and blanks inside a word', () => {
    const disguised = ['sh,it', 'sh/it', "sh'it", 'sh,itty', 's,h,i,t', 'sh\u03b9t', 'sh\u0456t', 'sh\u2800it', 'sh\u3164it', 's\u0307h\u0307i\u0307t\u0307'];
    for (const word of disguised) {
      expect(checkChat(`well ${word}`, 'block').ok, word).toBe(false);
      // Hide can't star out what it can't pinpoint, so it doesn't go.
      const hidden = checkChat(`well ${word}`, 'hide');
      expect(!hidden.ok || hidden.censored, word).toBe(true);
    }
    // Slurs the same, with the filter off.
    const slur = SLUR_WORDS.find((w) => w.length >= 6)!;
    expect(checkChat(`${slur.slice(0, 3)},${slur.slice(3)}`, 'none')).toEqual({ ok: false, reason: 'slur' });
  });

  it('doesn’t make swearing out of ordinary punctuation', () => {
    const fine = [
      'push,it', 'this.hit', "who're they", "he'll be here", "she'll win", "don't do that", "it's 10:30",
      'class/assignment', 'pass-it to me', 'grape-fruit', 'as-salaam alaikum', 'as,shown above', 'wash-it', 'brush it,then go',
      'semi-final', 'x-ray', "rock 'n' roll", 'room/r/BCDFGH', 'e.g. hearts', 'Cum laude'.replace('Cum', 'Magna'),
      'co-op', 'T-shirt', "o'clock", 'half-hour', 'ok...sure', 'yes,sir', 'piñata', 'café olé', 'Привет, как дела?', 'Καλημέρα σας',
    ];
    for (const text of fine) expect(checkChat(text, 'block').ok, text).toBe(true);
  });

  it('extra blocked words apply in every room', () => {
    expect(checkChat('you are a wombat', 'none', ['wombat'])).toEqual({ ok: false, reason: 'blocked-word' });
  });

  it('links, email addresses and phone numbers aren’t sent, whatever the setting', () => {
    const caught: [string, 'link' | 'email' | 'phone'][] = [
      ['look at https://example.org/x', 'link'],
      ['http:/ /x', 'link'],
      ['go to www.somewhere.net', 'link'],
      ['WWW.SOMEWHERE', 'link'],
      ['it’s on example.com', 'link'],
      ['example . com', 'link'],
      ['join discord.gg/abc', 'link'],
      ['gamesdrawer.com/r/BCDFGH', 'link'], // (even a table's own: Invite in the Menu is for that)
      ['bit.ly/3xyz', 'link'],
      ['funny-site.co.uk', 'link'],
      ['ｅｘａｍｐｌｅ．ｃｏｍ', 'link'],
      ['example。com', 'link'],
      ['mail me jo@gmail.com', 'email'],
      ['jo.smith+games@school.k12.us', 'email'],
      ['call 555-123-4567', 'phone'],
      ['(555) 123 4567', 'phone'],
      ['+44 20 7946 0958', 'phone'],
      ['5551234567', 'phone'],
      ['555.123.4567', 'phone'],
      ['１２３４５６７８', 'phone'],
    ];
    for (const [text, kind] of caught) {
      expect(contactIn(text), text).toBe(kind);
      for (const mode of ['none', 'hide', 'block'] as const) expect(checkChat(text, mode), `${text} (${mode})`).toEqual({ ok: false, reason: kind });
    }
  });

  it('everyday messages with dots, @ and numbers still go', () => {
    for (const text of [
      'done.so what now',
      'ok.me next',
      'that took 3.5 points',
      'e.g. the red one',
      'i.e. yes',
      'cards 3 4 5 6 7 8 9',
      'see you at 7:30',
      'on 12/07/2026',
      '@Penny nice shot',
      'Penny @ the river',
      'scores 120 - 95 - 80',
      'I have 1,000,000 points',
      'version 2.0.1',
      'Mr. Comet',
      'a.k.a. Judy',
      'call me later',
    ]) expect(contactIn(text), text).toBeNull();
  });

  // (Names are always checked on Block, whatever the table's setting: the server's room.ts.)
  it('on Block, a name passes and a rude word inside one is caught', () => {
    expect(checkChat('Captain Pancake', 'block').ok).toBe(true);
    expect(checkChat('Shithead', 'block').ok).toBe(false);
  });
});
