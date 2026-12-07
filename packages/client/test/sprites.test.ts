/** The Tanks pictures a battlefield fetches. */
import { describe, expect, it } from 'vitest';
import { tankPapers } from '../src/sprites';

describe('the felt sheets Tanks fetches', () => {
  it('are the sky, the mountains and the felt ground’s, on the site', () => {
    expect([...tankPapers(false)].sort()).toEqual(['air', 'charcoal', 'kraft', 'mist', 'olive', 'orange', 'rust', 'slate']);
  });

  it('add the other ground looks’ in development only (?ground=kraft|earth|clay)', () => {
    const dev = tankPapers(true);
    for (const sheet of tankPapers(false)) expect(dev).toContain(sheet);
    for (const sheet of ['grass', 'peach', 'butter']) {
      expect(dev).toContain(sheet);
      expect(tankPapers(false)).not.toContain(sheet);
    }
  });
});
