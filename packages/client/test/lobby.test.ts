import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';

let html = '';
vi.mock('../src/dom', () => ({ patchHtml: (_el: unknown, next: string) => void (html = next) }));

import { CLIP_LEAD, gameCardHtml, LobbyView } from '../src/lobby';

afterEach(() => vi.unstubAllGlobals());

describe('Game Choice’s clip', () => {
  it('sits in a place of its own that the redraw leaves to the switch, filled the first time', () => {
    expect(gameCardHtml('jigsaw')).toContain('<div class="gc-clips" data-key="clip" data-own data-clip="jigsaw"><video class="gc-clip" data-key="clip-jigsaw" src="/clips/jigsaw.mp4"');
  });

  it('has no poster on a new card: its place is the card’s white until the clip fades up (the still comes only if it won’t play)', () => {
    expect(gameCardHtml('jigsaw')).not.toContain('poster');
  });

  it('is filmed with its opening over before CLIP_LEAD, where a switch starts it: the filming script reads it', () => {
    const lib = createRequire(import.meta.url)('../../../scripts/clips/lib.cjs') as { clipLead(): number };
    expect(lib.clipLead()).toBe(CLIP_LEAD);
  });
});

describe('how many players, at the table', () => {
  it('doesn’t count someone who has gone, so the two people here can choose 2', () => {
    const el = { hidden: true, addEventListener() {}, removeEventListener() {}, contains: () => false, querySelector: () => null, innerHTML: '', dataset: {} };
    vi.stubGlobal('document', { getElementById: () => el, activeElement: null });
    const table = { pick: 'threethirteen', seats: [null, null, null, null], ready: [], players: 2 };
    const view = new LobbyView({ alias: 'jesse', table: () => table, voice: { available: false, micOf: () => null } } as never);
    view.onMembers([
      { id: 'jesse', name: 'Jesse', color: 0, connected: true },
      { id: 'mom', name: 'Mom', color: 1, connected: true },
      { id: 'gone', name: 'Sam', color: 2, connected: false },
    ]);
    expect(html).toMatch(/data-players="2" role="radio" aria-checked="true" type="button">2</);
    expect(html).toContain('2 players: just the people here, no computers.');
    view.dispose();
  });
});
