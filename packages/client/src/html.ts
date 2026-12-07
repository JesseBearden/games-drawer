import { TANK_COLORS } from '@tank/shared';

// The small helpers every screen uses. (Apart from state.ts, which is the Tanks game and only
// downloads with it.)

export function colorCss(i: number) {
  return TANK_COLORS[i]?.css ?? light(1);
}

/** A name inside a sentence: escaped, and never split across two lines ("Aunt Mary" stays together). */
export function nameHtml(name: string) {
  return `<span class="pc-nw">${escapeHtml(name)}</span>`;
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const namedColours = new Map<string, string>();
/** A colour from felt.css by its name (DESIGN.md: a colour is used by its name), read once. */
export function named(name: string): string {
  let c = namedColours.get(name);
  if (c === undefined) {
    c = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
    if (c) namedColours.set(name, c);
  }
  return c;
}

const rgbs = new Map<string, string>();
/** A named colour's red, green and blue ("17, 40, 117"), from its #rrggbb or, as --shade and --light are given, its numbers. */
function rgbOf(name: string): string | undefined {
  let c = rgbs.get(name);
  if (c === undefined) {
    const v = named(name);
    const hex = /^#([0-9a-f]{6})$/i.exec(v)?.[1];
    const parts = hex ? [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) : v.split(/\s+/).filter(Boolean);
    if (parts.length !== 3) return undefined;
    c = parts.join(', ');
    rgbs.set(name, c);
  }
  return c;
}

/** A colour from felt.css at a strength, for drawing on a canvas: tint('ink', 0.7). */
export function tint(name: string, alpha: number, fallback = '0, 0, 0'): string {
  return `rgba(${rgbOf(name) ?? fallback}, ${alpha})`;
}

/** The one shadow colour (felt.css --shade) at a strength, for drawing on a canvas. */
export function shade(alpha: number): string {
  return tint('shade', alpha);
}

/** The light from above (felt.css --light) at a strength, for drawing on a canvas. */
export function light(alpha: number): string {
  return tint('light', alpha, '255, 255, 255');
}
