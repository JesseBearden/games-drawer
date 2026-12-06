import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { originHostname } from '../src/guard';
import { pageMeta, serveStatic, writeFingerprints } from '../src/static';

describe('a game offered on staging only', () => {
  it('has a link preview on the staging site, and none on the live site', () => {
    expect(pageMeta('/river', true)?.title).toBe('River Game · Games Drawer');
    expect(pageMeta('/river', false)).toBeNull();
    expect(pageMeta('/river')).toBeNull();
    expect(pageMeta('/hearts', false)?.title).toBe('Hearts · Games Drawer');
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
