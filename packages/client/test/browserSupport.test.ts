/**
 * What the page's code may not use, because older iPhones and iPads can't run it. The build
 * rewrites newer ways of writing things for iOS 15 (`target` in vite.config.ts, and
 * scripts/release.ts checks its screen-size rules), but it adds no missing functions and can't
 * rewrite a lookbehind, so one of these stops a whole screen there.
 * Everything that reaches the page is checked: the client's own code and the shared code.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const roots = [path.join(here, '../src'), path.join(here, '../../shared/src')];

function sources(): { file: string; lines: string[] }[] {
  return roots.flatMap((root) =>
    readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.(ts|js)$/.test(f))
      .map((f) => ({ file: path.relative(path.join(here, '../..'), path.join(root, f)).replace(/\\/g, '/'), lines: readFileSync(path.join(root, f), 'utf8').split('\n') })),
  );
}

/** "file:line" for every line that matches. (A comment may name what the code may not use.) */
function uses(pattern: RegExp): string[] {
  const comment = /^\s*(\/\/|\/?\*)/;
  return sources().flatMap(({ file, lines }) => lines.flatMap((line, i) => (pattern.test(line) && !comment.test(line) ? [`${file}:${i + 1}`] : [])));
}

describe('code the page runs works on older iPhones and iPads', () => {
  it('finds the code to check', () => {
    const files = sources().map((s) => s.file);
    expect(files).toContain('client/src/main.ts');
    expect(files).toContain('shared/src/world.ts');
  });

  it('never uses .at() on a list or a string (Safari before 15.4: iOS 15.0 to 15.3)', () => {
    // arr[arr.length - 1] instead of arr.at(-1).
    expect(uses(/\.at\(/)).toEqual([]);
  });

  it('never uses a lookbehind in a regular expression (Safari before 16.4 can’t load a page with one)', () => {
    expect(uses(/\(\?<[=!]/)).toEqual([]);
  });
});
