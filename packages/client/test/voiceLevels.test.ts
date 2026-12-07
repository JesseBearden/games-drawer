import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Voice } from '../src/voice';
import { savedVoiceLevel, saveVoiceLevel } from '../src/voiceLevels';

// How loud each person is for you (the menu's sliders): kept on this device by name, and played
// at that level, through the audio element where its volume works and through Web Audio where it
// doesn't (iPhones and iPads).

let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('levels kept on this device', () => {
  it('keeps a level by name, whatever its case, and normal as nothing at all', () => {
    expect(savedVoiceLevel('Uncle Bob')).toBe(1);
    saveVoiceLevel('Uncle Bob', 0.55);
    expect(savedVoiceLevel('uncle bob ')).toBe(0.55);
    saveVoiceLevel('Liz', 0);
    expect(savedVoiceLevel('Liz')).toBe(0);
    saveVoiceLevel('UNCLE BOB', 1);
    expect(savedVoiceLevel('Uncle Bob')).toBe(1);
    expect(JSON.parse(store.get('tank.voiceLevels')!)).toEqual({ liz: 0 });
    saveVoiceLevel('Liz', 1);
    expect(store.has('tank.voiceLevels')).toBe(false);
  });

  it('keeps the 40 names set most recently', () => {
    for (let i = 0; i < 45; i++) saveVoiceLevel(`Person ${i}`, 0.5);
    saveVoiceLevel('Person 2', 0.3);
    const kept = Object.keys(JSON.parse(store.get('tank.voiceLevels')!));
    expect(kept).toHaveLength(40);
    expect(kept).not.toContain('person 0');
    expect(kept.at(-1)).toBe('person 2');
    expect(savedVoiceLevel('Person 2')).toBe(0.3);
  });

  it('ignores anything else that was kept', () => {
    store.set('tank.voiceLevels', '{"liz": 7, "sam": "loud"');
    expect(savedVoiceLevel('Liz')).toBe(1);
    store.set('tank.voiceLevels', '{"liz": 7, "sam": "loud"}');
    expect(savedVoiceLevel('Liz')).toBe(1);
    expect(savedVoiceLevel('Sam')).toBe(1);
  });
});

class FakeAudio {
  autoplay = false;
  muted = false;
  volume = 1;
  srcObject: unknown = null;
  setAttribute() {}
}

/** A voice with one link, to Bob. `fixedVolume`: an audio element's volume can't be set (an iPhone). */
function voiceWithBob(fixedVolume: boolean) {
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('document', {
    addEventListener: () => {},
    removeEventListener: () => {},
    createElement: () => (fixedVolume ? { set volume(_: number) {}, get volume() { return 1; } } : { volume: 1 }),
  });
  vi.stubGlobal('window', { setTimeout: () => 0, clearTimeout: () => {} });
  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal('RTCPeerConnection', class { close() {} });
  const v = new Voice('me', { enabled: true, iceServers: [] }, { send: () => {}, toast: () => {}, micHelp: () => {}, changed: () => {}, speaking: () => {} });
  const wired: string[] = [];
  const node = (name: string) => ({
    gain: { value: 1 },
    connect(to: { name?: string }) {
      wired.push(`${name}>${to.name ?? '?'}`);
      return to;
    },
    disconnect(to?: { name?: string }) {
      for (let i = wired.length - 1; i >= 0; i--) if (wired[i].startsWith(`${name}>`) && (!to || wired[i] === `${name}>${to.name}`)) wired.splice(i, 1);
    },
  });
  let gains = 0;
  const ctx = { destination: { name: 'speakers' }, createGain: () => ({ ...node(`gain${++gains}`), name: `gain${gains}` }) };
  Object.assign(v, { ctx });
  const link = (v as unknown as { createLink(alias: string): { audio: FakeAudio; source: unknown; gain: { gain: { value: number } } | null } }).createLink('bob');
  link.source = node('bob');
  return { v, link, wired };
}

describe('a person’s level', () => {
  it('is the audio element’s volume where that can be set: off is muted, normal is 1', () => {
    const { v, link, wired } = voiceWithBob(false);
    expect(v.peerLevel('bob')).toBe(1);
    v.setPeerLevel('bob', 0.4);
    expect(link.audio).toMatchObject({ muted: false, volume: 0.4 });
    v.setPeerLevel('bob', 0);
    expect(link.audio.muted).toBe(true);
    v.setPeerLevel('bob', 1);
    expect(link.audio).toMatchObject({ muted: false, volume: 1 });
    // (Never through Web Audio here: the element's own sound keeps the browser's echo cancelling.)
    expect(wired).toEqual([]);
  });

  it('works with a message’s Mute: muted is silent, and Unmute brings back the level they had', () => {
    const { v, link } = voiceWithBob(false);
    v.setPeerLevel('bob', 0.6);
    v.setPeerMuted('bob', true);
    expect(link.audio.muted).toBe(true);
    expect(v.peerLevel('bob')).toBe(0.6);
    v.setPeerMuted('bob', false);
    expect(link.audio).toMatchObject({ muted: false, volume: 0.6 });
  });

  it('goes through Web Audio where the element’s volume can’t be set, only part way down', () => {
    const { v, link, wired } = voiceWithBob(true);
    // Normal: the element as it always was.
    expect(link.audio.muted).toBe(false);
    expect(wired).toEqual([]);
    v.setPeerLevel('bob', 0.5);
    expect(link.audio.muted).toBe(true);
    expect(wired).toEqual(['bob>gain1', 'gain1>speakers']);
    expect(link.gain?.gain.value).toBe(0.5);
    v.setPeerLevel('bob', 0.3);
    expect(wired).toEqual(['bob>gain1', 'gain1>speakers']);
    expect(link.gain?.gain.value).toBe(0.3);
    // Off: silent, nothing through Web Audio either.
    v.setPeerLevel('bob', 0);
    expect(link.audio.muted).toBe(true);
    expect(wired).toEqual([]);
    expect(link.gain).toBeNull();
    v.setPeerLevel('bob', 1);
    expect(link.audio.muted).toBe(false);
    expect(wired).toEqual([]);
  });
});
