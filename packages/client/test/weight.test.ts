import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { PUZZLE_IMAGES } from '@tank/shared';

const client = fileURLToPath(new URL('..', import.meta.url));
const html = fs.readFileSync(`${client}/index.html`, 'utf8');
const size = (file: string) => fs.statSync(`${client}/public${file}`).size;

describe('the first visit’s weight', () => {
  it('the landing picture comes in smaller sizes', async () => {
    for (const width of [768, 1024]) {
      const file = `/art/together-${width}.webp`;
      expect(html).toContain(`${file} ${width}w`);
      expect((await sharp(`${client}/public${file}`).metadata()).width).toBe(width);
      expect(size(file)).toBeLessThan(size('/art/together.webp') / 2);
    }
  });

  it('what only one game shows doesn’t load on every page', () => {
    expect(html).not.toContain('/art/card-stock.webp');
    expect(html).not.toContain('src="/sprites/windsock.png"');
  });

  it('the solitaire games’ deals and rules come with their screen, not with the home page', () => {
    // Every file the page itself brings in, by its own imports (a game's screen is import()ed: gameViews.ts).
    const seen = new Set<string>();
    const follow = (file: string) => {
      if (seen.has(file) || !fs.existsSync(file)) return;
      seen.add(file);
      const src = fs.readFileSync(file, 'utf8').replace(/^import type [^;]+;/gm, '');
      for (const [, to] of src.matchAll(/^(?:import|export)\b[^;]*?from '(\.[^']+)';/gm)) follow(`${file.slice(0, file.lastIndexOf('/'))}/${to.replace(/^\.\//, '')}${/\.\w+$/.test(to) ? '' : '.ts'}`);
    };
    follow(`${client}/src/main.ts`);
    const names = [...seen].map((f) => f.slice(f.lastIndexOf('/') + 1));
    expect(names).toEqual(expect.arrayContaining(['shell.ts', 'lobby.ts', 'solSaved.ts']));
    expect(names.filter((n) => /^(solitaireDeals|solitaireView|solPlayer|solArt)/.test(n))).toEqual([]);
  });

  it('the Jigsaw picker’s thumbnails are 240 px, and light', async () => {
    let total = 0;
    for (const img of PUZZLE_IMAGES) {
      expect((await sharp(`${client}/public${img.thumb}`).metadata()).width, img.id).toBe(240);
      expect(size(img.thumb), img.id).toBeLessThan(16_000);
      total += size(img.thumb);
    }
    // Only a page's worth come when the picker opens, and All pictures draws 24 at a time as it
    // scrolls (jigsawPicker.ts). The gallery is in a new order each visit (user, 2026-12-28), so any
    // 24 can come first: opening it costs at most the heaviest 24 (263 KB that day; the limit was
    // 250 KB when the first 24 were always the same, and lighter).
    const heaviest = PUZZLE_IMAGES.map((img) => size(img.thumb)).sort((a, b) => b - a).slice(0, 24);
    expect(heaviest.reduce((n, bytes) => n + bytes, 0)).toBeLessThan(300_000);
    // Scrolling through every one stays light too (155 pictures, 2026-12-15: about 1.1 MB).
    expect(total).toBeLessThan(1_500_000);
  });
});
