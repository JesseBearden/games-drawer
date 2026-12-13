import { PROBLEM_DETAIL_MAX } from '@tank/shared';

/**
 * Telling the problem feed when voice stops working partway through a call, and which part went
 * quiet. User, 2026-12-12: on an iPad, a while into a call, "They couldn't hear me and I couldn't
 * hear them" until a reload, and nothing said why; "Is there additional logging we can add?"
 *
 * Every few seconds, while the page is showing and someone else is in voice, voice.ts takes a look
 * (VoiceLook). A look that stays wrong for STUCK_MS sends a "voice-stuck" note, and the first right
 * look after it a "voice-back" (none means the page was reloaded or left). A call can send up to
 * MAX_NOTES stuck notes: one each time it goes wrong, and one more when what's wrong changes
 * (user, 2026-12-13: a second problem later the same evening, someone who said they were muted
 * but couldn't mute, never reached the feed). A note is only states and counts: never a name, a
 * device number or an address.
 */
export interface VoiceLook {
  /** The page's sound: running, or suspended or (Safari) interrupted, when nothing goes out or plays through it. */
  sound: string;
  /** Your mic: working, silenced by the system (it sends nothing), ended, or not there. */
  mic: 'live' | 'silenced' | 'ended' | 'none';
  /** The mic's meter moved at all since the last look (false: nothing but silence came in; null: not known yet). */
  micHeard: boolean | null;
  /** You've muted yourself (not a problem; said so the note reads right). */
  muted: boolean;
  /** How long ago you last muted or unmuted (null: not in this call). */
  muteChangedAgoMs: number | null;
  /** Links to the others in voice, and how many are connected. */
  links: number;
  connected: number;
  /**
   * Others in voice with no working link for LINK_WAIT_MS or more ("Connecting…" or "Couldn't
   * connect" under their name), the longest such wait, and where that link stands, in a few words.
   */
  waiting: number;
  waitingMs: number;
  waitingHow: string | null;
  /** Links whose voice has arrived, and how many of those are playing. */
  withSound: number;
  playing: number;
  /** Connected links audio came in on, and went out on, since the last look, of those looked at before (null: none were). */
  arriving: number | null;
  leaving: number | null;
  known: number;
  /**
   * What the links send when it isn't the gated mic (as it should be while the page shows): the
   * plain mic, an old mic, or nothing. Empty when it's all as it should be.
   */
  sendingOdd: string[];
  /** While muted: links still sending a track that's switched on (sound goes out). */
  openWhileMuted: number;
  /** Others whose tags say muted, whose voice still arrives with sound in it (their mute isn't holding). */
  mutedHeard: number;
  /** How loud what went out was since the last look, 0 to 1, the loudest link (null: the browser won't say). */
  outLevel: number | null;
  /** How long you've been in voice, and how long ago the page came back on screen or reconnected (null: not lately). */
  inCallMs: number;
  shownAgoMs: number | null;
  reconnectedAgoMs: number | null;
}

/** A look that stays wrong this long is reported. */
export const STUCK_MS = 10_000;
/** "Back on screen", "reconnected" and "muted" are said when they were this recent. */
export const LATELY_MS = 5 * 60_000;
/** A link to someone in voice that hasn't worked for this long counts as stuck (connecting takes a few seconds). */
export const LINK_WAIT_MS = 20_000;
/** Looks in a row a new link may take to be counted before it's taken as working (6 s or so). */
export const UNSURE_LOOKS = 2;
/** Stuck notes in one call, at most (the feed takes 10 a day from a browser). */
export const MAX_NOTES = 3;
/**
 * Louder than this going out while muted is sound getting through the mute (-40 dB). Muted sends
 * silence: the gate closes in well under a second, and a note needs STUCK_MS of it.
 */
export const LEAK_LEVEL = 0.01;

/**
 * What's wrong on this device's side of the call, if anything: its sound, its mic (or a mic that
 * hears nothing at all), a voice that's arrived but isn't playing, audio not coming in, or going
 * out, on any connected link (a call sends all the time, silence too, so no packets means it's
 * stopped), someone in voice with no working link, sound going out while muted, sound coming in
 * from someone muted, or sending a mic that isn't there.
 */
export function whatsWrong(l: VoiceLook): string[] {
  const wrong: string[] = [];
  if (l.sound !== 'running') wrong.push('sound');
  if (l.mic !== 'live') wrong.push('mic');
  else if (l.micHeard === false) wrong.push('mic silent');
  if (l.playing < l.withSound) wrong.push('playing');
  if (l.known > 0 && l.arriving === 0) wrong.push('in');
  if (l.known > 0 && l.leaving === 0) wrong.push('out');
  if (l.waiting > 0) wrong.push('waiting');
  if (l.muted && (l.openWhileMuted > 0 || (l.outLevel ?? 0) > LEAK_LEVEL)) wrong.push('sending muted');
  if (l.mutedHeard > 0) wrong.push('hearing muted');
  if (!l.muted && l.sendingOdd.some((s) => s === 'old' || s === 'none')) wrong.push('sending');
  return wrong;
}

export function looksWrong(l: VoiceLook): boolean {
  return whatsWrong(l).length > 0;
}

const secs = (ms: number) => Math.round(ms / 1000);

/**
 * A look in a line for the feed, each part of it in states and counts (so each thing whatsWrong
 * finds shows), most telling first, as many as fit in `max` characters (the feed's, less what
 * goes in front).
 */
export function describeLook(l: VoiceLook, max = PROBLEM_DETAIL_MAX): string {
  const parts = [
    `sound ${l.sound}`,
    `mic ${l.mic}${l.micHeard === false && l.mic === 'live' ? ' silent' : ''}${l.muted ? ' (muted)' : ''}`,
    `links ${l.connected}/${l.links}`,
    l.waiting ? `${l.waiting} waiting ${secs(l.waitingMs)}s${l.waitingHow ? ` (${l.waitingHow})` : ''}` : '',
    l.muted && (l.openWhileMuted || l.outLevel !== null) ? `out while muted: ${l.openWhileMuted} open${l.outLevel === null ? '' : `, level ${Math.round(l.outLevel * 100)}%`}` : '',
    l.mutedHeard ? `sound from ${l.mutedHeard} muted` : '',
    l.sendingOdd.length ? `sending ${l.sendingOdd.join('+')}` : '',
    `playing ${l.playing}/${l.withSound}`,
    l.known ? `in ${l.arriving}/${l.known} out ${l.leaving}/${l.known}` : 'in/out ?',
    l.shownAgoMs !== null && l.shownAgoMs < LATELY_MS ? `shown ${secs(l.shownAgoMs)}s ago` : '',
    l.reconnectedAgoMs !== null && l.reconnectedAgoMs < LATELY_MS ? `reconnected ${secs(l.reconnectedAgoMs)}s ago` : '',
    l.muteChangedAgoMs !== null && l.muteChangedAgoMs < LATELY_MS ? `${l.muted ? 'muted' : 'unmuted'} ${secs(l.muteChangedAgoMs)}s ago` : '',
    `${Math.floor(l.inCallMs / 60_000)} min in`,
  ];
  let note = '';
  for (const part of parts) {
    if (!part) continue;
    const next = note ? `${note} · ${part}` : part;
    if (next.length <= max) note = next;
  }
  return note;
}

/** One call's watch: when a look has been wrong since, and which notes it's sent. */
export class VoiceWatch {
  /** When this wrong stretch began, what's wrong now, and since when that's been so. */
  private wrongSince: number | null = null;
  private wrong = '';
  private wrongChanged = 0;
  /** A stuck note is out (no voice-back yet): since when, and what it said was wrong. */
  private stuckSince: number | null = null;
  private said = '';
  private notes = 0;
  /** Right looks in a row that couldn't count audio yet (a link just made). */
  private unsure = 0;

  constructor(private send: (what: 'voice-stuck' | 'voice-back', detail: string) => void) {}

  seen(look: VoiceLook, now: number) {
    const wrong = whatsWrong(look).join(',');
    if (wrong) {
      this.unsure = 0;
      this.wrongSince ??= now;
      if (wrong !== this.wrong) {
        this.wrong = wrong;
        this.wrongChanged = now;
      }
      if (this.notes >= MAX_NOTES) return;
      // The first note once it's been wrong a while (whatever was wrong); another, while that one's
      // still out, only once something else has been wrong a while.
      const due = this.stuckSince === null ? now - this.wrongSince >= STUCK_MS : wrong !== this.said && now - this.wrongChanged >= STUCK_MS;
      if (!due) return;
      this.notes++;
      this.stuckSince ??= this.wrongSince;
      this.said = wrong;
      this.send('voice-stuck', describeLook(look));
      return;
    }
    // A link just made has no counts yet, so whether audio gets through isn't known: not back yet,
    // for a look or two. (2026-12-12, 9:04 pm: a voice-back said on the new link's first look,
    // before any audio was counted on it.)
    if (look.connected > 0 && look.known === 0 && this.unsure++ < UNSURE_LOOKS) return;
    this.unsure = 0;
    this.wrongSince = null;
    this.wrong = '';
    if (this.stuckSince !== null) {
      const head = `after ${secs(now - this.stuckSince)}s · `;
      this.send('voice-back', head + describeLook(look, PROBLEM_DETAIL_MAX - head.length));
      this.stuckSince = null;
      this.said = '';
    }
  }

  /** Not looking for a while (the page hidden, or nobody else in voice): a wrong stretch starts again. */
  away() {
    this.wrongSince = null;
    this.wrong = '';
  }
}
