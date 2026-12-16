import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GAMES, gameInfo, HERO_PICTURE, HERO_WIDE_PICTURE } from '@tank/shared';
import { originHostname } from '../src/guard';
import { pageMeta, serveStatic, withLandingPreload, withPageMeta, writeFingerprints } from '../src/static';

describe('a game offered on staging only', () => {
  it('has a link preview on the staging site, and none on the live site', () => {
    const info = gameInfo('river');
    const was = info.offered;
    try {
      info.offered = 'staging';
      expect(pageMeta('/river', true)?.title).toBe('River Game · Games Drawer');
      expect(pageMeta('/river', false)).toBeNull();
      expect(pageMeta('/river')).toBeNull();
      expect(pageMeta('/hearts', false)?.title).toBe('Hearts · Games Drawer');
    } finally {
      info.offered = was;
    }
    expect(pageMeta('/river', false)?.title).toBe('River Game · Games Drawer');
  });

  it('a game’s page previews with its own picture, and other pages keep the general one', () => {
    const hearts = pageMeta('/hearts', false)!;
    expect(hearts.image).toBe('/art/og/hearts.jpg');
    expect(hearts.imageAlt).toBe('A game of Hearts on the felt, over the words Play Hearts together.');
    expect(pageMeta('/r/BCDFG')?.image).toBeUndefined();
    expect(pageMeta('/privacy')?.image).toBeUndefined();
    const page =
      '<title>x</title><meta property="og:title" content="x" /><meta property="og:description" content="x" />' +
      '<meta property="og:image" content="/art/og.jpg" /><meta property="og:image:alt" content="general" />';
    const html = withPageMeta(page, hearts);
    expect(html).toContain('<meta property="og:image" content="/art/og/hearts.jpg" />');
    expect(html).toContain('<meta property="og:image:alt" content="A game of Hearts on the felt, over the words Play Hearts together." />');
    expect(withPageMeta(page, pageMeta('/r/BCDFG'))).toContain('content="/art/og.jpg"');
  });

  it('a table’s link shows the game the table is on; on Game Choice, the general picture', () => {
    const hearts = pageMeta('/r/BCDFGH', false, 'hearts')!;
    expect(hearts).toEqual({
      title: 'Join my table · Games Drawer',
      description: 'Come play Hearts with us. Tap to join.',
      image: '/art/og/hearts.jpg',
      imageAlt: 'A game of Hearts on the felt, over the words Play Hearts together.',
    });
    expect(pageMeta('/r/BCDFGH', false, null)).toEqual({ title: 'Join my table · Games Drawer', description: 'Come play a game with us. Tap to join.' });
    // Only a table's address: a game's page is still its own game.
    expect(pageMeta('/spades', false, 'hearts')?.image).toBe('/art/og/spades.jpg');
  });

  it('every game with a clip has its link-preview picture (npm run og)', () => {
    const og = path.join(__dirname, '..', '..', 'client', 'public', 'art', 'og');
    for (const g of GAMES.filter((g) => g.clip)) expect(fs.existsSync(path.join(og, `${g.id}.jpg`)), g.id).toBe(true);
  });

  it('the site’s name is read from an Origin or a Host header, port or not', () => {
    expect(originHostname('https://staging.gamesdrawer.com')).toBe('staging.gamesdrawer.com');
    expect(originHostname('staging.gamesdrawer.com')).toBe('staging.gamesdrawer.com');
    expect(originHostname('localhost:8790')).toBe('localhost');
    expect(originHostname('http://[::1]:8790')).toBe('[::1]');
    expect(originHostname(undefined)).toBe('');
    expect(originHostname('http://')).toBe('');
  });
});

describe('the landing’s picture, asked for from the page’s head', () => {
  const page = '<head><title>Games Drawer</title></head><body></body>';

  it('on / only: each picture with the page’s own copies and sizes, and when it’s the one shown', () => {
    const html = withLandingPreload(page, '/');
    const links = html.match(/<link [^>]+>/g)!;
    expect(links).toHaveLength(2);
    expect(links[0]).toContain(`imagesrcset="${HERO_PICTURE.srcset}" imagesizes="${HERO_PICTURE.sizes}"`);
    expect(links[0]).toContain('media="(max-width: 1039.98px), (max-height: 499.98px)"');
    expect(links[1]).toContain(`imagesrcset="${HERO_WIDE_PICTURE.srcset}" imagesizes="${HERO_WIDE_PICTURE.sizes}"`);
    expect(links[1]).toContain('media="(min-width: 1040px) and (min-height: 600px)"');
    for (const l of links) {
      expect(l).toMatch(/^<link rel="preload" as="image" .* fetchpriority="high" \/>$/);
      // (No href: a browser that can't choose from the copies asks for none.)
      expect(l).not.toContain(' href=');
    }
    expect(html.indexOf('</head>')).toBeGreaterThan(html.indexOf('fetchpriority'));
    for (const p of ['/hearts', '/r/BCDFGH', '/join', '/privacy', '/index.html', '/start']) expect(withLandingPreload(page, p), p).toBe(page);
  });

  it('is in the page sent for /, and not for a table’s link', async () => {
    release = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-static-'));
    const client = path.join(release, 'client');
    fs.mkdirSync(client, { recursive: true });
    fs.writeFileSync(path.join(client, 'index.html'), page);
    server = http.createServer((req, res) => serveStatic(client, new URL(req.url!, 'http://x').pathname, req, res));
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    expect((await (await fetch(`${base}/`)).text()).match(/rel="preload"/g)).toHaveLength(2);
    expect((await (await fetch(`${base}/?from=share`)).text()).match(/rel="preload"/g)).toHaveLength(2);
    for (const p of ['/r/BCDFGH', '/hearts']) expect(await (await fetch(`${base}${p}`)).text(), p).not.toContain('rel="preload"');
  });
});

let server: http.Server | undefined;
let release = '';
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  fs.rmSync(release, { recursive: true, force: true });
});

describe('fingerprints from the release', () => {
  it('are on the first response after a start, and only while they fit the file', async () => {
    release = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-static-'));
    const client = path.join(release, 'client');
    fs.mkdirSync(path.join(client, 'art', 'felt'), { recursive: true });
    fs.writeFileSync(path.join(client, 'art', 'felt', 'white.webp'), 'felt');
    fs.writeFileSync(path.join(client, 'art', 'swapped.webp'), 'old');
    writeFingerprints(client);
    fs.writeFileSync(path.join(client, 'art', 'swapped.webp'), 'a newer picture');

    server = http.createServer((req, res) => serveStatic(client, req.url!, req, res));
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const first = await fetch(`${base}/art/felt/white.webp`);
    const etag = first.headers.get('etag');
    expect(await first.text()).toBe('felt');
    expect(etag).toMatch(/^"[\w-]{27}"$/);
    expect((await fetch(`${base}/art/felt/white.webp`, { headers: { 'if-none-match': etag! } })).status).toBe(304);

    const swapped = await fetch(`${base}/art/swapped.webp`);
    expect([swapped.headers.get('etag'), await swapped.text()]).toEqual([null, 'a newer picture']);
    // The list itself is never served.
    expect((await fetch(`${base}/client-hashes.json`)).status).toBe(404);
  });
});

describe('a file in slices (byte ranges), as iPhones and iPads ask for a video', () => {
  const CLIP = '0123456789abcdefghij';

  /** A release with one clip and the page, served on a free port. `built`: with the release's fingerprints. */
  async function serveClip(built = true) {
    release = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-static-'));
    const client = path.join(release, 'client');
    fs.mkdirSync(path.join(client, 'clips'), { recursive: true });
    fs.writeFileSync(path.join(client, 'clips', 'dominoes.mp4'), CLIP);
    fs.writeFileSync(path.join(client, 'index.html'), '<title>Games Drawer</title>');
    if (built) writeFingerprints(client);
    server = http.createServer((req, res) => serveStatic(client, req.url!, req, res));
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  const ask = (url: string, headers: Record<string, string> = {}, method = 'GET') => fetch(url, { method, headers });

  it('sends the whole clip as a video, saying slices can be asked for', async () => {
    const base = await serveClip();
    const res = await ask(`${base}/clips/dominoes.mp4`);
    expect(res.status).toBe(200);
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('content-type')).toBe('video/mp4');
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
    expect(res.headers.get('content-length')).toBe('20');
    expect(await res.text()).toBe(CLIP);
  });

  it('sends one slice: from and to, from to the end, or the last few bytes', async () => {
    const base = await serveClip();
    const slice = async (range: string) => {
      const res = await ask(`${base}/clips/dominoes.mp4`, { range });
      return [res.status, res.headers.get('content-range'), res.headers.get('content-length'), await res.text()];
    };
    expect(await slice('bytes=2-5')).toEqual([206, 'bytes 2-5/20', '4', '2345']);
    expect(await slice('bytes=15-')).toEqual([206, 'bytes 15-19/20', '5', 'fghij']);
    expect(await slice('bytes=-4')).toEqual([206, 'bytes 16-19/20', '4', 'ghij']);
    // An end past the end of the file stops at the end; more than the whole file from the end is all of it.
    expect(await slice('bytes=10-999')).toEqual([206, 'bytes 10-19/20', '10', 'abcdefghij']);
    expect(await slice('bytes=-50')).toEqual([206, 'bytes 0-19/20', '20', CLIP]);
    const res = await ask(`${base}/clips/dominoes.mp4`, { range: 'bytes=0-0' });
    expect(res.headers.get('etag')).toMatch(/^"[\w-]{27}"$/);
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
  });

  it('a slice past the end is refused (416), saying how long the file is', async () => {
    const base = await serveClip();
    for (const range of ['bytes=20-', 'bytes=25-30', 'bytes=-0']) {
      const res = await ask(`${base}/clips/dominoes.mp4`, { range });
      expect([range, res.status, res.headers.get('content-range'), await res.text()]).toEqual([range, 416, 'bytes */20', '']);
    }
  });

  it('several slices, or a Range it can’t read, get the whole file', async () => {
    const base = await serveClip();
    for (const range of ['bytes=0-1,4-5', 'bytes=5-2', 'bytes=-', 'items=0-1', 'bytes=a-b']) {
      const res = await ask(`${base}/clips/dominoes.mp4`, { range });
      expect([range, res.status, res.headers.get('content-range'), await res.text()]).toEqual([range, 200, null, CLIP]);
    }
  });

  it('If-Range: a slice only while the browser’s copy is this one; otherwise the whole file', async () => {
    const base = await serveClip();
    const etag = (await ask(`${base}/clips/dominoes.mp4`)).headers.get('etag')!;
    const withIfRange = async (ifRange: string) => {
      const res = await ask(`${base}/clips/dominoes.mp4`, { range: 'bytes=2-5', 'if-range': ifRange });
      return [ifRange, res.status, await res.text()];
    };
    expect(await withIfRange(etag)).toEqual([etag, 206, '2345']);
    for (const other of ['"an-older-copy"', `W/${etag}`, 'Wed, 21 Oct 2026 07:28:00 GMT']) expect(await withIfRange(other)).toEqual([other, 200, CLIP]);
  });

  it('HEAD with a Range gets the slice’s headers and no body', async () => {
    const base = await serveClip();
    const res = await ask(`${base}/clips/dominoes.mp4`, { range: 'bytes=2-5' }, 'HEAD');
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 2-5/20');
    expect(res.headers.get('content-length')).toBe('4');
    expect(await res.text()).toBe('');
  });

  it('"still the same" (304) works as before, Range or not', async () => {
    const base = await serveClip();
    const etag = (await ask(`${base}/clips/dominoes.mp4`)).headers.get('etag')!;
    expect((await ask(`${base}/clips/dominoes.mp4`, { 'if-none-match': etag })).status).toBe(304);
    const res = await ask(`${base}/clips/dominoes.mp4`, { 'if-none-match': etag, range: 'bytes=2-5' });
    expect([res.status, res.headers.get('content-range')]).toEqual([304, null]);
  });

  it('a slice is never fingerprinted as if it were the file', async () => {
    const base = await serveClip(false);
    const slice = await ask(`${base}/clips/dominoes.mp4`, { range: 'bytes=0-3' });
    expect([slice.status, slice.headers.get('etag'), await slice.text()]).toEqual([206, null, '0123']);
    // Only sending the whole file works it out, from the whole file.
    const whole = await ask(`${base}/clips/dominoes.mp4`);
    expect([whole.status, whole.headers.get('etag'), await whole.text()]).toEqual([200, null, CLIP]);
    const again = await ask(`${base}/clips/dominoes.mp4`);
    expect(again.headers.get('etag')).toBe(`"${crypto.createHash('sha1').update(CLIP).digest('base64url')}"`);
  });

  it('pages (home, index.html, an invite link) are sent whole, as before', async () => {
    const base = await serveClip();
    for (const p of ['/', '/index.html', '/r/ABCDE']) {
      const res = await ask(`${base}${p}`, { range: 'bytes=0-3' });
      expect([p, res.status, res.headers.get('content-type'), res.headers.get('accept-ranges'), res.headers.get('content-range')]).toEqual([p, 200, 'text/html; charset=utf-8', null, null]);
      expect(await res.text()).toMatch(/^<title>.+<\/title>$/);
    }
  });
});
