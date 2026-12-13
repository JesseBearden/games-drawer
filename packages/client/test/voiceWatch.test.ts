import { describe, expect, it } from 'vitest';
import { PROBLEM_DETAIL_MAX, scrubProblemText } from '@tank/shared';
import { describeLook, looksWrong, STUCK_MS, VoiceWatch, type VoiceLook } from '../src/voiceWatch';

/** A call that's working: three others, all connected, playing, audio both ways. */
const fine = (o: Partial<VoiceLook> = {}): VoiceLook => ({
  sound: 'running',
  mic: 'live',
  muted: false,
  links: 3,
  connected: 3,
  withSound: 3,
  playing: 3,
  arriving: 3,
  leaving: 3,
  known: 3,
  inCallMs: 6 * 60_000,
  shownAgoMs: null,
  reconnectedAgoMs: null,
  ...o,
});

describe('what counts as voice not working', () => {
  it('this device’s sound, its mic, a voice not playing, or no audio in or out', () => {
    expect(looksWrong(fine())).toBe(false);
    // Muting yourself isn't a problem: audio still goes out (silence).
    expect(looksWrong(fine({ muted: true }))).toBe(false);
    expect(looksWrong(fine({ sound: 'interrupted' }))).toBe(true);
    expect(looksWrong(fine({ sound: 'suspended' }))).toBe(true);
    expect(looksWrong(fine({ mic: 'silenced' }))).toBe(true);
    expect(looksWrong(fine({ mic: 'ended' }))).toBe(true);
    expect(looksWrong(fine({ playing: 2 }))).toBe(true);
    expect(looksWrong(fine({ arriving: 0 }))).toBe(true);
    expect(looksWrong(fine({ leaving: 0 }))).toBe(true);
  });

  it('one other person’s side going quiet isn’t this device’s problem', () => {
    // Nothing from one of three (their phone, their network): theirs, not ours.
    expect(looksWrong(fine({ arriving: 2 }))).toBe(false);
    // Still connecting, or not looked at twice yet: nothing to go on.
    expect(looksWrong(fine({ connected: 1, known: 0, arriving: null, leaving: null }))).toBe(false);
  });
});

describe('the note', () => {
  it('says which part went quiet in states and counts, short enough for the feed, and nothing scrubbing would take out', () => {
    const look = fine({ sound: 'interrupted', mic: 'silenced', muted: true, playing: 0, arriving: 3, leaving: 0, shownAgoMs: 15_400, reconnectedAgoMs: 40_000 });
    const note = describeLook(look);
    expect(note).toBe('sound interrupted · mic silenced (muted) · links 3/3 · playing 0/3 · in 3/3 out 0/3 · 6 min in · shown 15s ago · reconnected 40s ago');
    expect(scrubProblemText(note)).toBe(note);
    // The longest it gets, with "after …" in front, still fits whole.
    const longest = `after 99999s · ${describeLook(fine({ sound: 'interrupted', mic: 'silenced', muted: true, links: 9, connected: 9, withSound: 9, playing: 0, arriving: 0, leaving: 0, known: 9, inCallMs: 600 * 60_000, shownAgoMs: 299_000, reconnectedAgoMs: 299_000 }))}`;
    expect(longest.length).toBeLessThanOrEqual(PROBLEM_DETAIL_MAX);
    // Back on screen or reconnected long ago isn't said.
    expect(describeLook(fine({ shownAgoMs: 3_600_000, reconnectedAgoMs: 3_600_000 }))).not.toMatch(/shown|reconnected/);
    expect(describeLook(fine({ known: 0, arriving: null, leaving: null }))).toContain('in/out ?');
  });
});

describe('one call’s watch', () => {
  const watch = () => {
    const sent: [string, string][] = [];
    return { w: new VoiceWatch((what, detail) => sent.push([what, detail])), sent };
  };

  it('a blip isn’t reported; stuck for 10 seconds is, once; and coming back is, once', () => {
    const { w, sent } = watch();
    w.seen(fine({ sound: 'interrupted' }), 0);
    w.seen(fine({ sound: 'interrupted' }), 6000);
    w.seen(fine(), 9000);
    expect(sent).toEqual([]);
    w.seen(fine({ sound: 'interrupted' }), 12_000);
    w.seen(fine({ sound: 'interrupted' }), 12_000 + STUCK_MS);
    expect(sent.map(([what]) => what)).toEqual(['voice-stuck']);
    expect(sent[0][1]).toMatch(/^sound interrupted/);
    w.seen(fine({ sound: 'interrupted' }), 30_000);
    w.seen(fine(), 52_000);
    expect(sent.map(([what]) => what)).toEqual(['voice-stuck', 'voice-back']);
    expect(sent[1][1]).toMatch(/^after 40s · sound running/);
    // Again later in the same call: already said.
    w.seen(fine({ mic: 'silenced' }), 60_000);
    w.seen(fine({ mic: 'silenced' }), 80_000);
    w.seen(fine(), 90_000);
    expect(sent).toHaveLength(2);
  });

  it('time away (page hidden, or nobody else in voice) starts a wrong stretch again', () => {
    const { w, sent } = watch();
    w.seen(fine({ leaving: 0 }), 0);
    w.away();
    w.seen(fine({ leaving: 0 }), 15_000);
    expect(sent).toEqual([]);
    w.seen(fine({ leaving: 0 }), 15_000 + STUCK_MS);
    expect(sent.map(([what]) => what)).toEqual(['voice-stuck']);
  });

  it('a call that never comes back says nothing more (the page was reloaded or left)', () => {
    const { w, sent } = watch();
    for (let t = 0; t <= 60_000; t += 3000) w.seen(fine({ playing: 0, arriving: 0, leaving: 0 }), t);
    expect(sent.map(([what]) => what)).toEqual(['voice-stuck']);
  });
});
