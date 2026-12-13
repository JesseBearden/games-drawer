/**
 * Telling the problem feed when voice stops working partway through a call, and which part went
 * quiet. User, 2026-12-12: on an iPad, a while into a call, "They couldn't hear me and I couldn't
 * hear them" until a reload, and nothing said why; "Is there additional logging we can add?"
 *
 * Every few seconds, while the page is showing and someone else is in voice, voice.ts takes a look
 * (VoiceLook). A look that stays wrong for STUCK_MS sends one "voice-stuck" note, and the first
 * right look after it one "voice-back" (none means the page was reloaded or left). Each once a
 * call. A note is only states and counts: never a name, a device number or an address.
 */
export interface VoiceLook {
  /** The page's sound: running, or suspended or (Safari) interrupted, when nothing goes out or plays through it. */
  sound: string;
  /** Your mic: working, silenced by the system (it sends nothing), ended, or not there. */
  mic: 'live' | 'silenced' | 'ended' | 'none';
  /** You've muted yourself (not a problem; said so the note reads right). */
  muted: boolean;
  /** Links to the others in voice, and how many are connected. */
  links: number;
  connected: number;
  /** Links whose voice has arrived, and how many of those are playing. */
  withSound: number;
  playing: number;
  /** Connected links audio came in on, and went out on, since the last look, of those looked at before (null: none were). */
  arriving: number | null;
  leaving: number | null;
  known: number;
  /** How long you've been in voice, and how long ago the page came back on screen or reconnected (null: not lately). */
  inCallMs: number;
  shownAgoMs: number | null;
  reconnectedAgoMs: number | null;
}

/** A look that stays wrong this long is reported. */
export const STUCK_MS = 10_000;
/** "Back on screen" and "reconnected" are said when they were this recent. */
export const LATELY_MS = 5 * 60_000;

/**
 * Something on this device's side of the call isn't working: its sound, its mic, a voice that's
 * arrived but isn't playing, or audio not coming in, or going out, on any connected link. (A
 * call sends all the time, silence too, so no packets means it's stopped.)
 */
export function looksWrong(l: VoiceLook): boolean {
  if (l.sound !== 'running' || l.mic !== 'live') return true;
  if (l.playing < l.withSound) return true;
  return l.known > 0 && (l.arriving === 0 || l.leaving === 0);
}

const secs = (ms: number) => Math.round(ms / 1000);

/** A look in a line for the feed (well under the feed's 160 characters). */
export function describeLook(l: VoiceLook): string {
  const parts = [
    `sound ${l.sound}`,
    `mic ${l.mic}${l.muted ? ' (muted)' : ''}`,
    `links ${l.connected}/${l.links}`,
    `playing ${l.playing}/${l.withSound}`,
    l.known ? `in ${l.arriving}/${l.known} out ${l.leaving}/${l.known}` : 'in/out ?',
    `${Math.floor(l.inCallMs / 60_000)} min in`,
  ];
  if (l.shownAgoMs !== null && l.shownAgoMs < LATELY_MS) parts.push(`shown ${secs(l.shownAgoMs)}s ago`);
  if (l.reconnectedAgoMs !== null && l.reconnectedAgoMs < LATELY_MS) parts.push(`reconnected ${secs(l.reconnectedAgoMs)}s ago`);
  return parts.join(' · ');
}

/** One call's watch: when a look has been wrong since, and which notes it's sent. */
export class VoiceWatch {
  private wrongSince: number | null = null;
  private stuckSince: number | null = null;
  private backSent = false;

  constructor(private send: (what: 'voice-stuck' | 'voice-back', detail: string) => void) {}

  seen(look: VoiceLook, now: number) {
    if (looksWrong(look)) {
      this.wrongSince ??= now;
      if (this.stuckSince === null && now - this.wrongSince >= STUCK_MS) {
        this.stuckSince = this.wrongSince;
        this.send('voice-stuck', describeLook(look));
      }
      return;
    }
    this.wrongSince = null;
    if (this.stuckSince !== null && !this.backSent) {
      this.backSent = true;
      this.send('voice-back', `after ${secs(now - this.stuckSince)}s · ${describeLook(look)}`);
    }
  }

  /** Not looking for a while (the page hidden, or nobody else in voice): a wrong stretch starts again. */
  away() {
    this.wrongSince = null;
  }
}
