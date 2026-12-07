import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string) => fs.readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const setup = read('setup.sh');
const caddyfiles = ['Caddyfile.direct', 'Caddyfile.cloudfront'].map((name) => ({ name, text: read(name) }));
const SOCKET = '/run/caddy/admin.sock';

describe('Caddy’s admin API on a box', () => {
  it('listens on a socket only Caddy’s account can write to, never on a port', () => {
    for (const { name, text } of caddyfiles) {
      const admin = text.split('\n').filter((l) => /^\s*admin\b/.test(l));
      expect(admin, name).toEqual([`\tadmin unix/${SOCKET}|0200`]);
      expect(text, name).not.toMatch(/localhost:2019|:2019\b/);
    }
  });

  it('in a folder systemd makes each time Caddy starts, owned by Caddy and closed to every other account but root', () => {
    const dropIn = /printf '(\[Service\][^']*)' > \/etc\/systemd\/system\/caddy\.service\.d\/admin-socket\.conf/.exec(setup);
    expect(dropIn).not.toBeNull();
    expect(dropIn![1].split('\\n').filter(Boolean)).toEqual(['[Service]', 'RuntimeDirectory=caddy', 'RuntimeDirectoryMode=0700']);
    // The folder is /run/<RuntimeDirectory>: the socket's.
    expect(SOCKET.startsWith('/run/caddy/')).toBe(true);
    // In place (and systemd told) before Caddy is restarted with the new Caddyfile.
    const written = setup.indexOf('admin-socket.conf');
    expect(setup.indexOf('systemctl daemon-reload', written)).toBeLessThan(setup.indexOf('systemctl restart caddy'));
  });

  it('a Caddy without the socket (the one the package started) is restarted; one with it is reloaded, keeping every connection', () => {
    expect(setup).toContain(`if [ -S ${SOCKET} ] && systemctl is-active --quiet caddy; then\n    systemctl reload caddy\n  else\n    systemctl restart caddy\n  fi`);
    // A reload through the old address would fail on a new box, and fail the deploy.
    expect(setup).not.toContain('reload-or-restart caddy');
  });
});
