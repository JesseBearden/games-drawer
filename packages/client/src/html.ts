import { TANK_COLORS } from '@tank/shared';

// The small helpers every screen uses. (Apart from state.ts, which is the Tanks game and only
// downloads with it.)

export function colorCss(i: number) {
  return TANK_COLORS[i]?.css ?? '#fff';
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

const shades = new Map<number, string>();
/** The one shadow colour (felt.css --shade) at a strength, for drawing on a canvas. */
export function shade(alpha: number): string {
  let c = shades.get(alpha);
  if (c === undefined) {
    const rgb = named('shade').split(/\s+/).filter(Boolean);
    c = rgb.length === 3 ? `rgba(${rgb.join(', ')}, ${alpha})` : `rgba(0, 0, 0, ${alpha})`;
    if (rgb.length === 3) shades.set(alpha, c);
  }
  return c;
}
