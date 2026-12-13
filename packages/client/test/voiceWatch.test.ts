import { describe, expect, it } from 'vitest';
import { PROBLEM_DETAIL_MAX, scrubProblemText } from '@tank/shared';
import { describeLook, looksWrong, MAX_NOTES, STUCK_MS, VoiceWatch, whatsWrong, type VoiceLook } from '../src/voiceWatch';

/** A call that's working: three others, all connected, playing, audio both ways. */
const fine = (o: Partial<VoiceLook> = {}): VoiceLook => ({
  sound: 'running',
  mic: 'live',
  micHeard: true,
  muted: false,
  muteChangedAgoMs: null,
  links: 3,
  connected: 3,
  waiting: 0,
  waitingMs: 0,
  waitingHow: null,
  withSound: 3,
  playing: 3,
  arriving: 3,
  leaving: 3,
  known: 3,
  sendingOdd: [],
  openWhileMuted: 0,
  mutedHeard: 0,
  outLevel: 0,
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

  it('a mic that hears nothing at all: nobody can hear you, though audio still goes out', () => {
    expect(whatsWrong(fine({ micHeard: false }))).toEqual(['mic silent']);
    // Not looked at yet: nothing to go on.
    expect(looksWrong(fine({ micHeard: null }))).toBe(false);
  });

  it('someone in voice with no working link for a while ("Connecting…" under their name)', () => {
    // User, 2026-12-13: it "kept saying" that under someone's name, and the feed heard nothing.
    expect(whatsWrong(fine({ links: 3, connected: 2, waiting: 1, waitingMs: 45_000, waitingHow: 'answers, relay, got offer, checking' }))).toEqual(['waiting']);
    // Still connecting, or not looked at twice yet, isn't (waiting counts only links down a while).
    expect(looksWrong(fine({ connected: 1, known: 0, arriving: null, leaving: null }))).toBe(false);
  });

  it('sound going out while you’re muted, by the track sent or by how loud it was', () => {
    // User, 2026-12-13: someone whose page said muted, and who couldn't mute.
    expect(whatsWrong(fine({ muted: true, openWhileMuted: 1 }))).toEqual(['sending muted']);
    expect(whatsWrong(fine({ muted: true, outLevel: 0.2 }))).toEqual(['sending muted']);
    // The last of the gate closing, or the browser not saying: not a leak.
    expect(looksWrong(fine({ muted: true, outLevel: 0.005 }))).toBe(false);
    expect(looksWrong(fine({ muted: true, outLevel: null }))).toBe(false);
    // Unmuted, sound going out is talking.
    expect(looksWrong(fine({ outLevel: 0.3 }))).toBe(false);
  });

  it('sound coming in from someone whose tag says muted: their mute isn’t holding', () => {
    expect(whatsWrong(fine({ mutedHeard: 1 }))).toEqual(['hearing muted']);
    expect(describeLook(fine({ mutedHeard: 1 }))).toContain(' · sound from 1 muted · ');
  });

  it('sending an old mic or nothing; the plain mic is only a leak while muted (and then the track says so)', () => {
    expect(whatsWrong(fine({ sendingOdd: ['old'] }))).toEqual(['sending']);
    expect(whatsWrong(fine({ sendingOdd: ['none'] }))).toEqual(['sending']);
    expect(looksWrong(fine({ sendingOdd: ['plain'] }))).toBe(false);
    expect(looksWrong(fine({ muted: true, sendingOdd: ['plain'] }))).toBe(false);
  });

  it('one other person’s side going quiet isn’t this device’s problem', () => {
    // Nothing from one of three (their phone, their network): theirs, not ours.
    expect(looksWrong(fine({ arriving: 2 }))).toBe(false);
  });
});

describe('the note', () => {
  it('says which part went quiet in states and counts, short enough for the feed, and nothing scrubbing would take out', () => {
    const look = fine({ sound: 'interrupted', mic: 'silenced', muted: true, playing: 0, arriving: 3, leaving: 0, outLevel: null, shownAgoMs: 15_400, reconnectedAgoMs: 40_000 });
    const note = describeLook(look);
    expect(note).toBe('sound interrupted · mic silenced (muted) · links 3/3 · playing 0/3 · in 3/3 out 0/3 · shown 15s ago · reconnected 40s ago · 6 min in');
    expect(scrubProblemText(note)).toBe(note);
    // Back on screen or reconnected long ago isn't said.
    expect(describeLook(fine({ shownAgoMs: 3_600_000, reconnectedAgoMs: 3_600_000 }))).not.toMatch(/shown|reconnected/);
    expect(describeLook(fine({ known: 0, arriving: null, leaving: null }))).toContain('in/out ?');
  });

  it('says what the new checks found: a link that won’t connect, sound out while muted, an odd track, and when you last muted', () => {
    const waiting = describeLook(fine({ connected: 2, waiting: 1, waitingMs: 95_400, waitingHow: 'answers, relay, got offer, checking', shownAgoMs: 29_000 }));
    expect(waiting).toBe('sound running · mic live · links 2/3 · 1 waiting 95s (answers, relay, got offer, checking) · playing 3/3 · in 3/3 out 3/3 · shown 29s ago · 6 min in');
    expect(scrubProblemText(waiting)).toBe(waiting);
    const leak = describeLook(fine({ muted: true, muteChangedAgoMs: 40_000, openWhileMuted: 1, outLevel: 0.12, sendingOdd: ['plain'] }));
    expect(leak).toBe('sound running · mic live (muted) · links 3/3 · out while muted: 1 open, level 12% · sending plain · playing 3/3 · in 3/3 out 3/3 · muted 40s ago · 6 min in');
    expect(scrubProblemText(leak)).toBe(leak);
    expect(describeLook(fine({ micHeard: false }))).toMatch(/^sound running · mic live silent · /);
    expect(describeLook(fine({ muteChangedAgoMs: 12_000 }))).toContain('unmuted 12s ago');
  });

  it('the longest it gets still fits the feed, with "after …" in front too, keeping the parts that matter most', () => {
    const worst = fine({
      sound: 'interrupted',
      mic: 'silenced',
      muted: true,
      muteChangedAgoMs: 299_000,
      links: 9,
      connected: 1,
      waiting: 8,
      waitingMs: 9_999_000,
      waitingHow: 'answers, relay, have-remote-pranswer, disconnected',
      withSound: 9,
      playing: 0,
      arriving: 0,
      leaving: 0,
      known: 9,
      sendingOdd: ['none', 'old', 'plain'],
      openWhileMuted: 9,
      mutedHeard: 8,
      outLevel: 1,
      inCallMs: 600 * 60_000,
      shownAgoMs: 299_000,
      reconnectedAgoMs: 299_000,
    });
    const note = describeLook(worst);
    expect(note.length).toBeLessThanOrEqual(PROBLEM_DETAIL_MAX);
    expect(note).toMatch(/^sound interrupted · mic silenced \(muted\) · links 1\/9 · 8 waiting 9999s/);
    expect(scrubProblemText(note)).toBe(note);
    // A voice-back's "after …" in front still fits: its note gives up room for it.
    const sent: string[] = [];
    const w = new VoiceWatch((_, detail) => sent.push(detail));
    w.seen(worst, 0);
    w.seen(worst, STUCK_MS);
    w.seen(fine({ ...worst, sound: 'running', mic: 'live', muted: false, connected: 9, waiting: 0, playing: 9, arriving: 9, leaving: 9, sendingOdd: [], openWhileMuted: 0, mutedHeard: 0 }), 99_999_000);
    expect(sent[1]).toMatch(/^after 99999s · sound running/);
    expect(sent[1].length).toBeLessThanOrEqual(PROBLEM_DETAIL_MAX);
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
  });

  it('going wrong again later in the same call is reported again, up to MAX_NOTES times', () => {
    // User, 2026-12-13: a second problem the same evening never reached the feed.
    const { w, sent } = watch();
    let t = 0;
    const stretch = (look: VoiceLook) => {
      for (let i = 0; i <= 5; i++) w.seen(look, (t += 3000));
      w.seen(fine(), (t += 3000));
    };
    stretch(fine({ leaving: 0 }));
    stretch(fine({ muted: true, openWhileMuted: 1 }));
    expect(sent.map(([what]) => what)).toEqual(['voice-stuck', 'voice-back', 'voice-stuck', 'voice-back']);
    expect(sent[2][1]).toContain('out while muted: 1 open');
    for (let i = 0; i < 5; i++) stretch(fine({ waiting: 1, waitingMs: 30_000 }));
    expect(sent.filter(([what]) => what === 'voice-stuck')).toHaveLength(MAX_NOTES);
  });

  it('something else going wrong while a note is still out is reported too; the same thing going on isn’t', () => {
    const { w, sent } = watch();
    for (let t = 0; t <= 60_000; t += 3000) w.seen(fine({ leaving: 0 }), t);
    expect(sent.map(([what]) => what)).toEqual(['voice-stuck']);
    // Still not sending, and now someone's link won't connect either.
    for (let t = 63_000; t <= 75_000; t += 3000) w.seen(fine({ leaving: 0, waiting: 1, waitingMs: 25_000 }), t);
    expect(sent.map(([what]) => what)).toEqual(['voice-stuck', 'voice-stuck']);
    expect(sent[1][1]).toContain('1 waiting 25s');
    // Back: one voice-back, timed from the start.
    w.seen(fine(), 78_000);
    expect(sent.map(([what]) => what)).toEqual(['voice-stuck', 'voice-stuck', 'voice-back']);
    expect(sent[2][1]).toMatch(/^after 78s · /);
  });

  it('isn’t back until audio has been counted on the new link (or a few looks have passed without counts)', () => {
    // 2026-12-12, 9:04 pm: a voice-back on a rebuilt link's first look, before anything was counted.
    const { w, sent } = watch();
    for (let t = 0; t <= 12_000; t += 3000) w.seen(fine({ arriving: 0 }), t);
    expect(sent.map(([what]) => what)).toEqual(['voice-stuck']);
    const fresh = fine({ known: 0, arriving: null, leaving: null });
    w.seen(fresh, 15_000);
    w.seen(fresh, 18_000);
    expect(sent).toHaveLength(1);
    // Counted, and audio arrives: back.
    w.seen(fine(), 21_000);
    expect(sent.map(([what]) => what)).toEqual(['voice-stuck', 'voice-back']);
    // A browser that never gives counts: back after a few looks all the same.
    const other = watch();
    for (let t = 0; t <= 12_000; t += 3000) other.w.seen(fine({ sound: 'interrupted', known: 0, arriving: null, leaving: null }), t);
    for (let t = 15_000; t <= 24_000; t += 3000) other.w.seen(fresh, t);
    expect(other.sent.map(([what]) => what)).toEqual(['voice-stuck', 'voice-back']);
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
