import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GAMES } from '@tank/shared';

// The games' clips on Game Choice's card, filmed by npm run clips (scripts/clips).
const dir = fileURLToPath(new URL('../public/clips', import.meta.url));
const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
const wanted = GAMES.filter((g) => g.clip).flatMap((g) => [`${g.id}.mp4`, `${g.id}.webp`]);

describe('the games’ clips', () => {
  it('every game with clip: true has its video and its still', () => {
    expect(wanted.filter((f) => !files.includes(f))).toEqual([]);
  });

  it('every file in public/clips belongs to a game with clip: true', () => {
    expect(files.filter((f) => !wanted.includes(f))).toEqual([]);
  });

  it('each video has its index first, so a phone can start it before the rest comes', () => {
    for (const f of files.filter((x) => x.endsWith('.mp4'))) {
      const head = fs.readFileSync(`${dir}/${f}`).subarray(0, 64);
      const ftyp = head.readUInt32BE(0);
      expect([head.toString('latin1', 4, 8), head.toString('latin1', ftyp + 4, ftyp + 8)], f).toEqual(['ftyp', 'moov']);
    }
  });
});
